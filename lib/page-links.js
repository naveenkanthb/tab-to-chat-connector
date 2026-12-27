// Runs INSIDE a web page, so it must be self-contained.
// Lists the visible links and finds the site's own search box.
export function pageLinks() {
  const tidy = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const status = performance.getEntriesByType('navigation')[0]?.responseStatus ?? 0;
  const robots = [...document.querySelectorAll('meta[name="robots" i]')].map((m) => m.content.toLowerCase()).join(',');
  const NEXT = /^(next( page)?|older( posts)?|more results|अगला|[›»→])[ ›»→]*$/i;

  const byHref = new Map();
  let n = 0;
  if (!/nofollow|none/.test(robots)) {
    for (const a of document.querySelectorAll('a[href]')) {
      if (++n > 3000) break;
      if (!/^https?:$/.test(a.protocol) || a.hasAttribute('download') || /\b(nofollow|sponsored)\b/i.test(a.rel)) continue;
      // Links people can't see are often traps for automated tools.
      if (!a.getClientRects().length || getComputedStyle(a).visibility !== 'visible') continue;
      const text = (tidy(a.innerText) || tidy(a.getAttribute('aria-label')) || tidy(a.querySelector('img[alt]')?.alt) || tidy(a.title)).slice(0, 200);
      const next = /\bnext\b/i.test(a.rel) || NEXT.test(text) || NEXT.test(tidy(a.getAttribute('aria-label')));
      const old = byHref.get(a.href);
      if (!old) byHref.set(a.href, { href: a.href, text, next });
      else { if (text.length > old.text.length) old.text = text; old.next ||= next; }
    }
    const link = document.querySelector('link[rel="next"][href]');
    if (link && /^https?:/.test(link.href)) byHref.set(link.href, { href: link.href, text: 'Next', next: true });
  }

  let search = null;
  for (const f of document.forms) {
    if ((f.getAttribute('method') || 'get').toLowerCase() !== 'get') continue;
    const box = [...f.querySelectorAll('input[name]')].find((i) => (i.type === 'search' || i.type === 'text') &&
      (i.type === 'search' || /^(q|k|s|query|search|keywords?|search_?(query|term|text)|field-keywords|text|term)$/i.test(i.name) ||
        /search/i.test(`${i.placeholder} ${i.getAttribute('aria-label') ?? ''} ${f.getAttribute('role') ?? ''} ${f.getAttribute('action') ?? ''}`)));
    if (!box) continue;
    const extra = {};
    for (const h of f.querySelectorAll('input[type="hidden"][name]')) {
      if (h.value.length <= 60 && !/token|csrf|session|auth|nonce|key/i.test(h.name)) extra[h.name] = h.value;
    }
    const action = new URL(f.getAttribute('action') || location.href, document.baseURI);
    if (/^https?:$/.test(action.protocol)) { search = { action: action.href, param: box.name, extra }; break; }
  }
  return { status, links: [...byHref.values()], search, canonical: document.querySelector('link[rel="canonical"][href]')?.href ?? '' };
}
