// Picks the passages that match the task, inside a size limit. Runs locally.

const STOP = new Set((`a an and any are as at be been but by can could did do does for from give get had has have how i
 if in into is it its just like make me my need of on or our out please should show so some tell than that the their
 them then there these they this those to up us want was we were what when where which who why will with would you your
 across all each every open opened tab tabs page pages site sites website websites browser chrome
 find filter list look search check read compare summarise summarize summary extract collect using use information info
 about best top good u ur im i'm pls plz kindly available avilable availble avail provide result results answer tell
 right now currently today im want wanna need help`).split(/\s+/));

// "16GB" and "16 GB" should count as the same thing.
const tokens = (text) => text.toLowerCase().normalize('NFKC')
  .replace(/(\d)(gb|tb|mb|ghz|hz|inch|mp|mah|kg|km|cm|mm)\b/g, '$1 $2')
  .match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

export function words(text) {
  return tokens(text)
    .map((w) => (/^[a-z]{4,}$/.test(w) && w.endsWith('s') && !w.endsWith('ss')
      ? (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.slice(0, -1)) : w));
}

export function keywords(task) {
  const raw = tokens(task);
  const kept = raw.filter((w) => !STOP.has(w) && (w.length > 1 || !/[a-z]/.test(w)));
  return [...new Set(words(kept.join(' ')))];
}

const WANTS_PRICE = /\b(price|prices|cost|costs|cheap|cheaper|cheapest|expensive|budget|deal|deals|discount)\b/i;
const HAS_PRICE = /(?:[$€£¥₹]|\b(?:rs|inr|usd|eur|gbp)\b\.?)\s*\d|\d\s*(?:€|₹|\b(?:inr|usd|eur|gbp)\b)/i;
const WANTS_BEST = /\b(best|top|good|better|rated|rating|ratings|review|reviews|recommend|recommended)\b/i;
const HAS_RATING = /\brating\b|\bout of 5\b|\d(\.\d)? ?(stars?|★)|★\s*\d/i;
const WANTS_DATE = /\b(date|dates|deadline|deadlines|when|schedule|due)\b/i;
const HAS_DATE = /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b|\b\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

// Words for a site's own search box: no filler, no site name, no "cheapest".
export function searchWords(task, host = '') {
  const raw = tokens(task);
  const site = new Set(host.split('.'));
  const kept = raw.filter((w) => !STOP.has(w) && !site.has(w) && (w.length > 1 || !/[a-z]/.test(w)));
  const plain = kept.filter((w) => !WANTS_PRICE.test(w) && !/^(price|review|detail)s?$/.test(w));
  return [...new Set(plain.length ? plain : kept)].slice(0, 8).join(' ');
}

export function passages(text, size = 500) {
  const out = [];
  let cur = '';
  const flush = () => { if (cur) out.push(cur); cur = ''; };
  for (let line of text.split('\n')) {
    while (line.length > size) {
      flush();
      let at = line.lastIndexOf('. ', size) + 1;
      if (at < size / 2) at = line.lastIndexOf(' ', size);
      if (at < size / 2) at = size;
      out.push(line.slice(0, at).trim());
      line = line.slice(at).trim();
    }
    if (cur.length + line.length + 1 > size) flush();
    if (line) cur = cur ? `${cur}\n${line}` : line;
  }
  flush();
  return out;
}

// pages: [{ id, title, url, text }]
// Returns { used: [{...page, excerpt, trimmed}], unmatched: [page], generic }
export function selectPassages(task, pages, { perTab = 6000, total = 30000, dropUnmatched = true } = {}) {
  const terms = keywords(task);
  const docs = pages.map((page) => ({
    page,
    title: new Set(words(page.title ?? '')),
    parts: passages(page.text).map((text, i) => {
      const counts = new Map();
      for (const w of words(text)) counts.set(w, (counts.get(w) ?? 0) + 1);
      return { text, i, counts };
    }),
  }));

  // Rare words matter more than words found everywhere.
  const all = docs.flatMap((d) => d.parts);
  const weight = new Map(terms.map((t) => {
    const n = all.filter((p) => p.counts.has(t)).length;
    return [t, Math.log(1 + (all.length + 1) / (n + 0.5))];
  }));

  for (const d of docs) {
    let hits = 0;
    for (const p of d.parts) {
      let s = 0;
      for (const t of terms) {
        const c = p.counts.get(t) ?? 0;
        s += weight.get(t) * (c / (c + 1));
      }
      hits += s;
      if (WANTS_PRICE.test(task) && HAS_PRICE.test(p.text)) s += 1.5;
      if (WANTS_BEST.test(task) && HAS_RATING.test(p.text)) s += 1.5;
      if (WANTS_DATE.test(task) && HAS_DATE.test(p.text)) s += 1.5;
      p.score = s;
    }
    d.matched = hits > 0 || terms.some((t) => d.title.has(t));
  }

  // Tasks like "summarise my tabs" have nothing to match on, so keep every tab.
  const generic = !docs.some((d) => d.matched);
  const keep = generic || !dropUnmatched ? docs : docs.filter((d) => d.matched);
  const unmatched = docs.filter((d) => !keep.includes(d)).map((d) => d.page);

  // Short pages take what they need; longer ones share what is left.
  let left = total;
  const order = [...keep].sort((a, b) => a.page.text.length - b.page.text.length);
  order.forEach((d, n) => {
    d.budget = Math.min(perTab, d.page.text.length, Math.floor(left / (order.length - n)));
    left -= d.budget;
  });

  const used = keep.map((d) => {
    if (d.page.text.length <= d.budget) return { ...d.page, excerpt: d.page.text, trimmed: false };
    // The opening gives context, then best matches, then reading order.
    // When filtering, keep only matching passages and their neighbours.
    const hit = (i) => d.parts[i]?.score > 0;
    const near = d.parts.filter((p) => hit(p.i) || hit(p.i - 1) || hit(p.i + 1));
    const pool = dropUnmatched && near.length ? near : d.parts;
    const ranked = [...pool].sort((a, b) => b.score - a.score || a.i - b.i);
    const first = d.parts[0];
    const queue = [ranked[0], first, ...ranked].filter((p, i, arr) => arr.indexOf(p) === i);
    const chosen = [];
    let room = d.budget;
    for (const p of queue) {
      if (p.text.length + 5 <= room) { chosen.push(p); room -= p.text.length + 5; }
      else if (!chosen.length) { chosen.push({ ...p, text: p.text.slice(0, room) }); break; }
    }
    chosen.sort((a, b) => a.i - b.i);
    let excerpt = '';
    chosen.forEach((p, i) => {
      if (i) excerpt += p.i === chosen[i - 1].i + 1 ? '\n' : '\n...\n';
      excerpt += p.text;
    });
    return { ...d.page, excerpt, trimmed: true };
  });
  return { used, unmatched, generic };
}
