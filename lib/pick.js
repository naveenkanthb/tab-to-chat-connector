// Finds the open tabs a task is about, so the user doesn't have to tick them.
import { blockedReason, chatName, isPrivate, namedTabs, siteName } from './sites.js';
import { keywords, words } from './rank.js';

// True when a word is the site's name with one slip, such as "amazom" for amazon.
export function isSlip(word, name) {
  if (name.length < 6 || word === name || word[0] !== name[0] || Math.abs(word.length - name.length) > 1) return false;
  let i = 0;
  while (i < word.length && word[i] === name[i]) i++;
  const a = word.slice(i);
  const b = name.slice(i);
  return a.slice(1) === b.slice(1) || a === b.slice(1) || a.slice(1) === b ||
    (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2));
}

export function siteNames(tabs) {
  const ok = tabs.filter((t) => !t.discarded && !blockedReason(t.url) && !chatName(t.url) && !isPrivate(t.url));
  return [...new Set(ok.map((t) => siteName(t.url)))].filter((n) => n.length > 2);
}

// Corrects misspelled site names, so the right tab is found and the search stays clean.
export function fixNames(task, tabs) {
  const names = siteNames(tabs);
  return task.replace(/[a-z0-9]+/gi, (w) => names.find((n) => isSlip(w.toLowerCase(), n)) ?? w);
}

export function pickTabs(task, tabs) {
  const open = tabs.filter((t) => !t.discarded && !blockedReason(t.url) && !chatName(t.url));
  const ok = open.filter((t) => !isPrivate(t.url));
  const said = new Set(task.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const mentions = (list) => {
    const strong = namedTabs(task, list);
    return strong.length ? strong : list.filter((t) => said.has(siteName(t.url)));
  };
  const named = mentions(ok);
  if (named.length) return { tabs: named, named: true };
  // Never open a private tab on a guess. Say so instead.
  const hidden = mentions(open);
  if (hidden.length) return { tabs: [], named: true, privateTab: hidden[0] };
  return { tabs: ok, named: false };
}

// When no site is named, search only from the tabs whose content fits best.
export function bestSeeds(task, pages, most = 3) {
  const terms = keywords(task);
  if (!terms.length) return [];
  const scored = pages.map((page) => {
    const title = new Set(words(page.title ?? ''));
    const text = new Set(words(page.text));
    return { page, score: terms.reduce((n, t) => n + (title.has(t) ? 2 : text.has(t) ? 1 : 0), 0) };
  }).sort((a, b) => b.score - a.score);
  const top = scored[0]?.score ?? 0;
  return scored.filter((s) => s.score > 0 && s.score >= top / 2).slice(0, most).map((s) => s.page);
}
