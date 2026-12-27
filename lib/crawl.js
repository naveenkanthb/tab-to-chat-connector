// Finds more pages for the task without any AI, the way a focused web crawler
// does: keep a list of links, open the best match first, repeat until the limit.
import { chatName, isPrivate, originPattern, parseUrl } from './sites.js';
import { extractPage } from './extract.js';
import { pageLinks } from './page-links.js';
import { parseRobots, ALLOW_ALL, ALLOW_NONE } from './robots.js';
import { isActionLink } from './risk.js';
import { keywords, searchWords, words } from './rank.js';

const MAX_DEPTH = 3;
const WORKERS = 3;
const LOAD_TIMEOUT = 15000;
const TRACKING = /^(utm_\w+|gclid|fbclid|msclkid|dclid|igshid|mc_[ce]id|ref|ref_|ref_src|spm|_ga)$/i;
const FILES = /\.(pdf|zip|rar|7z|gz|dmg|pkg|exe|msi|apk|docx?|xlsx?|pptx?|csv|mp[34]|avi|mov|jpe?g|png|gif|webp|svg|ico|xml|json|rss)$/i;
const ADS = /(^|\.)(doubleclick\.net|googleadservices\.com|googlesyndication\.com|adservice\.google\.\w+)$/;
const CHECK = /captcha|verify (that )?you('| a)?re (a )?human|are you a robot|not a robot|unusual traffic|access denied|checking your browser|enable javascript and cookies/i;

// Tabs this file opened. The panel hides them from its list.
const readers = new Set();
const KEY = `readers:${globalThis.location?.pathname}`;
const share = () => chrome.storage.session.set({ [KEY]: [...readers] }).catch(() => {});

// Includes tabs opened by the other part of the extension (panel or background).
export async function allReaders() {
  const all = await chrome.storage.session.get(null);
  return new Set([...readers, ...Object.entries(all).filter(([k]) => k.startsWith('readers:')).flatMap(([, ids]) => ids)]);
}

// If Chrome stopped the background part mid-run, close what it left open.
export async function closeLeftovers() {
  const { [KEY]: ids = [] } = await chrome.storage.session.get(KEY);
  const old = ids.filter((id) => !readers.has(id));
  if (old.length) await chrome.tabs.remove(old).catch(() => {});
  share();
}

export const closeReaders = () => { const ids = [...readers]; if (ids.length) chrome.tabs.remove(ids).catch(() => {}); };

const base = (host) => host.replace(/^www\./, '');
export const sameSite = (a, b) => base(a) === base(b) || a.endsWith('.' + base(b));

// One address per page, so the same page isn't opened twice.
export function normalize(url) {
  let u = parseUrl(url);
  if (!u || !/^https?:$/.test(u.protocol)) return null;
  // Search engines wrap results in a redirect. Go straight to the target.
  const target = (/(^|\.)google\./.test(u.hostname) && u.pathname === '/url' && (u.searchParams.get('q') ?? u.searchParams.get('url'))) ||
    (u.hostname.endsWith('duckduckgo.com') && u.searchParams.get('uddg'));
  if (target) { u = parseUrl(target); if (!u || !/^https?:$/.test(u.protocol)) return null; }
  u.hash = ''; u.username = ''; u.password = '';
  // Some shops add tracking to the path, such as /dp/B0123/ref=sr_1_4
  u.pathname = u.pathname.replace(/\/ref=[^/]*$/, '') || '/';
  for (const k of [...new Set(u.searchParams.keys())]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  return u.href;
}

// Pages that would repeat for ever, or aren't web pages at all.
export function isTrap(url) {
  const u = new URL(url);
  const parts = u.pathname.split('/').filter(Boolean);
  return url.length > 600 || FILES.test(u.pathname) || ADS.test(u.hostname) ||
    parts.length > 12 || parts.some((p) => p.length > 1 && parts.filter((x) => x === p).length > 2);
}

export function scoreLink({ text, href, next }, terms, { depth, parentMatched, index = 0 }) {
  if (!terms.length) return text.length > 15 || next ? 1 - index * 0.001 - depth * 0.3 : 0;
  const label = new Set(words(text));
  let path = href;
  try { path = decodeURIComponent(new URL(href).pathname); } catch { /* keep the raw address */ }
  const inUrl = new Set(words(path.replace(/[_-]/g, ' ')));
  const hits = terms.filter((t) => label.has(t) || inUrl.has(t)).length;
  let score = (hits / terms.length) * 3 + (terms.some((t) => label.has(t)) ? 0.5 : 0);
  if (next && parentMatched) score = Math.max(score, 1.2);
  return score > 0 ? Math.max(score - depth * 0.3, 0.01) : 0;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function inject(tabId, func, args = []) {
  let timer;
  try {
    const [frame] = await Promise.race([
      chrome.scripting.executeScript({ target: { tabId }, func, args }),
      new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), 10000); }),
    ]);
    return frame?.result ?? null;
  } catch { return null; } finally { clearTimeout(timer); }
}

// Opens an address in a background tab, so pages built with JavaScript work too.
async function withReader(url, signal, use) {
  const tab = await chrome.tabs.create({ url, active: false });
  readers.add(tab.id);
  share();
  try {
    chrome.tabs.update(tab.id, { muted: true }).catch(() => {});
    const end = Date.now() + LOAD_TIMEOUT;
    let now;
    do {
      await sleep(200);
      if (signal.aborted) return null;
      now = await chrome.tabs.get(tab.id).catch(() => null);
      if (!now) return null;
    } while ((now.status !== 'complete' || !now.url || now.url === 'about:blank') && Date.now() < end);
    return await use(now);
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
    readers.delete(tab.id);
    share();
  }
}

async function readRobots(origin, signal) {
  try {
    const r = await fetch(`${origin}/robots.txt`, {
      credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    });
    if (r.status >= 500) return ALLOW_NONE;
    if (!r.ok) return ALLOW_ALL;
    return parseRobots(await r.text());
  } catch { return ALLOW_NONE; }
}

// seeds: [{ tabId, page }] - ticked tabs that were already read.
export async function crawl({ task, seeds, maxPages, otherSites, signal, hasAccess, log, progress }) {
  // A site's own name is on all of its pages, so it says nothing about relevance.
  const names = new Set(seeds.flatMap((s) => words(parseUrl(s.page.url).hostname)));
  const terms = keywords(task).filter((t) => !names.has(t));
  const seen = new Set();
  const texts = new Set(seeds.map((s) => s.page.text.slice(0, 5000)));
  const frontier = [];
  const hosts = new Map();
  const pages = [];
  const skipped = { robots: new Set(), blocked: new Set(), noRobots: new Set() };
  let active = 0;
  let attempts = 0;

  const host = (url) => {
    const { origin } = new URL(url);
    if (!hosts.has(origin)) hosts.set(origin, { origin, busy: false, readyAt: 0, stopped: false, rules: null });
    return hosts.get(origin);
  };

  function addLinks(found, home, depth, parentMatched) {
    found.links.forEach((l, index) => {
      const url = normalize(l.href);
      if (!url || seen.has(url) || isTrap(url) || isActionLink(l.text, url)) return;
      const name = new URL(url).hostname;
      if (isPrivate(url) || chatName(url)) return;
      if (!sameSite(name, home) && !otherSites) return;
      const score = scoreLink({ ...l, href: url }, terms, { depth, parentMatched, index });
      if (score <= 0) return;
      const old = frontier.find((f) => f.url === url);
      if (old) { old.score = Math.max(old.score, score); return; }
      // Following "Next" stays on the same level.
      const level = l.next ? depth : depth + 1;
      if (level <= MAX_DEPTH) frontier.push({ url, home, depth: level, score });
    });
  }

  for (const s of seeds) {
    const name = parseUrl(s.page.url).hostname;
    seen.add(normalize(s.page.url));
    if (isPrivate(s.page.url)) continue;
    const found = await inject(s.tabId, pageLinks);
    if (!found) continue;
    if (found.search && terms.length) {
      const u = new URL(found.search.action);
      for (const [k, v] of Object.entries(found.search.extra)) u.searchParams.set(k, v);
      const query = searchWords(task, name);
      u.searchParams.set(found.search.param, query);
      const url = normalize(u.href);
      if (query && sameSite(u.hostname, name) && !seen.has(url) && !frontier.some((f) => f.url === url)) {
        frontier.push({ url, home: name, depth: 0, score: 5, search: query });
      }
    }
    addLinks(found, name, 0, terms.some((t) => words(s.page.text).includes(t)));
  }

  const roomLeft = () => pages.length + active < maxPages && attempts < maxPages * 2 + 5;

  function take() {
    frontier.sort((a, b) => b.score - a.score);
    const now = Date.now();
    const i = frontier.findIndex((f) => { const h = host(f.url); return h.stopped || (!h.busy && h.readyAt <= now); });
    return i < 0 ? null : frontier.splice(i, 1)[0];
  }

  async function visit(item) {
    const h = host(item.url);
    if (h.stopped || seen.has(item.url)) return;
    seen.add(item.url);
    if (!(await hasAccess(originPattern(item.url)))) return;
    h.rules ??= await readRobots(h.origin, signal);
    if (signal.aborted) return;
    if (h.rules.unreachable) { h.stopped = true; skipped.noRobots.add(new URL(item.url).hostname); return; }
    if (!h.rules.allows(item.url)) { skipped.robots.add(item.url); return; }
    attempts++;
    await withReader(item.url, signal, async (tab) => {
      // A redirect can lead somewhere else, so check again where it ended up.
      const here = parseUrl(tab.url);
      if (!here || !/^https?:$/.test(here.protocol) || isPrivate(tab.url) || chatName(tab.url)) return;
      if (!sameSite(here.hostname, item.home) && !otherSites) return;
      await sleep(700);
      const [page, found] = [await inject(tab.id, extractPage), await inject(tab.id, pageLinks)];
      if (signal.aborted || !page?.text || !found) return;
      const refused = [401, 403, 429, 503].includes(found.status);
      if (refused || (page.text.length < 1500 && CHECK.test(`${page.title} ${page.text}`))) {
        if (found.status !== 401) { h.stopped = true; skipped.blocked.add(here.hostname); }
        return;
      }
      if (found.status >= 400) return;
      seen.add(normalize(page.url));
      const print = page.text.slice(0, 5000);
      if (texts.has(print) || pages.length >= maxPages) return;
      texts.add(print);
      const inPage = new Set(words(`${page.title} ${page.text}`));
      const matched = !terms.length || terms.some((t) => inPage.has(t));
      pages.push({ id: `found-${pages.length}`, title: page.title || page.url, url: page.url, text: page.text, cut: page.cut });
      log(item.search ? `Searched ${here.hostname} for "${item.search}"` : `Opened ${page.title || page.url}`);
      progress(pages.length);
      if (matched) addLinks(found, item.home, item.depth, matched);
    });
  }

  async function worker() {
    while (!signal.aborted) {
      if (!roomLeft() && !active) break;
      const item = roomLeft() ? take() : null;
      if (!item) {
        if (!active && !frontier.length) break;
        await sleep(150);
        continue;
      }
      const h = host(item.url);
      h.busy = true;
      active++;
      try { await visit(item); } catch { /* one bad page must not stop the rest */ } finally {
        active--;
        h.busy = false;
        // Be polite: one page at a time per site, with a pause in between.
        h.readyAt = Date.now() + Math.min(Math.max(h.rules?.delay ?? 0, 1), 10) * 1000;
      }
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker));

  const notes = [];
  if (skipped.robots.size) notes.push(`Not opened, the site asks automated tools to stay out (robots.txt): ${skipped.robots.size} ${skipped.robots.size === 1 ? 'page' : 'pages'}`);
  for (const n of skipped.noRobots) notes.push(`Stopped on ${n}: its robots.txt could not be read`);
  for (const n of skipped.blocked) notes.push(`Stopped on ${n}: it refused or asked for a human check`);
  return { pages, notes };
}
