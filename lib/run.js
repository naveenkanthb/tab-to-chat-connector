// The main job: read the chosen tabs, look for more pages, and build the result.
// Used by the side panel and by requests typed in a chat.
import { blockedReason, originPattern, parseUrl } from './sites.js';
import { extractPage } from './extract.js';
import { selectPassages } from './rank.js';
import { chatPrompt, sourceList } from './prompt.js';
import { askClaude } from './anthropic.js';
import { crawl } from './crawl.js';
import { bestSeeds } from './pick.js';

const PAGE_TIMEOUT = 10000;

export const hasAccess = (url) => chrome.permissions.contains({ origins: [originPattern(url)] }).catch(() => false);

export function withTimeout(promise, ms) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, no) => { t = setTimeout(() => no(new Error('timeout')), ms); }),
  ]).finally(() => clearTimeout(t));
}

const originOf = (url) => parseUrl(url)?.origin ?? '';
const skipReason = (t) => blockedReason(t.url) ?? (t.discarded ? 'Sleeping' : null);

async function readTab(picked) {
  const t = await chrome.tabs.get(picked.id).catch(() => null);
  if (!t) return { skip: 'closed before it was read' };
  if (originOf(t.url) !== originOf(picked.url)) return { skip: 'moved to another site before it was read' };
  const reason = skipReason(t);
  if (reason) return { skip: reason.toLowerCase() };
  if (!(await hasAccess(t.url))) return { skip: 'you did not allow access to this site' };
  try {
    const [frame] = await withTimeout(chrome.scripting.executeScript({
      target: { tabId: t.id }, func: extractPage, injectImmediately: true,
    }), PAGE_TIMEOUT);
    const r = frame?.result;
    if (r?.error) return { skip: r.error };
    if (!r?.text) return { skip: 'no readable text' };
    // The page may have navigated between the check above and the read.
    if (originOf(r.url) !== originOf(picked.url)) return { skip: 'moved to another site before it was read' };
    return { page: { id: t.id, title: r.title || t.title, url: r.url, text: r.text, cut: r.cut } };
  } catch (e) {
    return { skip: e.message === 'timeout' ? 'did not respond' : 'Chrome blocked access to this page' };
  }
}

export async function gather({ task, chosen, named, auto, settings, signal, say, log, startSteps = () => {} }) {
  const stopped = () => signal.aborted;
  const stopIfAsked = () => { if (stopped()) throw new DOMException('Stopped', 'AbortError'); };
  const follow = settings.reach === 'links';
  const report = [];
  const pages = [];
  let done = 0;
  say(`Reading 0 of ${chosen.length} tabs...`);
  const queue = [...chosen];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let t; !stopped() && (t = queue.shift());) {
      const r = await readTab(t);
      if (r.page) pages.push(r.page); else report.push(`Skipped: ${t.title}: ${r.skip}`);
      done++;
      if (!stopped()) say(`Reading ${done} of ${chosen.length} tabs...`);
    }
  }));
  stopIfAsked();
  if (!pages.length) {
    throw new Error(`No tabs could be read. ${report.length === 1 ? report[0] : `First reason: ${report[0]}`}`);
  }

  const order = new Map(chosen.map((t, i) => [t.id, i]));
  pages.sort((a, b) => order.get(a.id) - order.get(b.id));

  let found = { pages: [], notes: [] };
  if (follow) {
    startSteps();
    say('Looking for matching pages...');
    found = await crawl({
      task, seeds: (named || !auto ? pages : bestSeeds(task, pages)).map((page) => ({ tabId: page.id, page })), maxPages: settings.maxPages, otherSites: settings.otherSites, signal: signal,
      hasAccess: (pattern) => chrome.permissions.contains({ origins: [pattern] }).catch(() => false),
      log: (s) => { if (!stopped()) log(s); },
      progress: (n) => { if (!stopped()) say(`Opened ${n} of up to ${settings.maxPages} more pages...`); },
    });
    stopIfAsked();
    pages.push(...found.pages);
  }

  const api = settings.mode === 'api';
  const { used, unmatched, generic } = selectPassages(task, pages, {
    perTab: settings.perTab, total: settings.total, dropUnmatched: !api || auto,
  });

  let output;
  let answerCut = false;
  if (api) {
    say('Waiting for the answer...');
    const a = await askClaude({ key: settings.key, workspace: settings.workspace, model: settings.model, task, pages: used, signal: signal });
    output = `${a.text}\n\n${sourceList(used)}`;
    answerCut = a.cut;
  } else {
    output = chatPrompt(task, used);
  }
  stopIfAsked();

  const trimmed = used.filter((p) => p.trimmed || p.cut);
  const lines = [
    ...used.map((p) => `Used${p.trimmed || p.cut ? ', shortened' : ''}: ${p.title}`),
    ...unmatched.map((p) => `Left out, no words from your task: ${p.title}`),
    ...found.notes,
    ...report,
  ];
  const extra = used.filter((p) => String(p.id).startsWith('found-')).length;
  const facts = [`Used ${used.length - extra} of ${chosen.length} tabs${follow ? ` and ${extra} pages it opened` : ''}.`];
  if (named) facts.push(`Your task named ${[...new Set(chosen.map((t) => parseUrl(t.url).hostname))].join(', ')}, so other tabs were left alone.`);
  else if (auto && generic) facts.push('No open tab clearly fits. Try naming the site, such as "on Amazon".');
  if (found.notes.length) facts.push('Some links were not opened. See below.');
  if (unmatched.length) facts.push(`${unmatched.length} did not match the task.`);
  if (report.length) facts.push(`${report.length} could not be read.`);
  if (trimmed.length) facts.push(`${trimmed.length} shortened to fit your limits.`);
  if (generic && !api && !auto) facts.push('No tab contained words from your task, so all were kept.');
  if (answerCut) facts.push('The answer hit its length limit and is incomplete.');
  return { output, facts, lines, used };
}
