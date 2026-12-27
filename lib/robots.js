// Reads robots.txt, the file where a site says which pages automated tools may
// open. Follows RFC 9309: longest matching rule wins, and Allow wins a tie.
const NAME = 'tabtochatconnector';

const encode = (s) => s.replace(/[^\x21-\x7e]/g, (c) => encodeURIComponent(c)).replace(/%[0-9a-f]{2}/gi, (h) => h.toUpperCase());

// * matches anything and a final $ means "ends here". No regular expressions,
// so a strange pattern can't freeze the panel.
export function matchesRule(pattern, path) {
  const ends = pattern.endsWith('$');
  const parts = (ends ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (let i = 1; i < parts.length; i++) {
    if (ends && i === parts.length - 1) {
      return path.length - parts[i].length >= at && path.endsWith(parts[i]);
    }
    const found = path.indexOf(parts[i], at);
    if (found < 0) return false;
    at = found + parts[i].length;
  }
  return !ends || at === path.length;
}

export function parseRobots(text) {
  const groups = [];
  let group = null;
  let naming = false;
  for (const raw of text.slice(0, 512000).split(/\r\n|\r|\n/)) {
    const m = raw.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!naming) { group = { agents: [], rules: [], delay: 0 }; groups.push(group); }
      naming = true;
      group.agents.push(m[2].toLowerCase());
    } else if (key === 'allow' || key === 'disallow' || key === 'crawl-delay') {
      naming = false;
      if (!group) continue;
      if (key === 'crawl-delay') group.delay = Number(m[2]) || 0;
      else if (m[2]) group.rules.push({ allow: key === 'allow', path: encode(m[2]) });
    }
  }
  const mine = groups.filter((g) => g.agents.includes(NAME));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = use.flatMap((g) => g.rules);
  return {
    delay: Math.max(0, ...use.map((g) => g.delay)),
    allows(url) {
      const u = new URL(url);
      const path = encode(u.pathname + u.search);
      let best = null;
      for (const r of rules) {
        if (!matchesRule(r.path, path)) continue;
        if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
      }
      return !best || best.allow;
    },
  };
}

export const ALLOW_ALL = { delay: 0, allows: () => true };
export const ALLOW_NONE = { delay: 0, allows: () => false, unreachable: true };
