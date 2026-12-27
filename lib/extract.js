// Runs INSIDE the web page through chrome.scripting, so it must be fully
// self-contained: no imports and no outside variables.
export function extractPage() {
  if (document.contentType === 'application/pdf') return { error: 'PDF' };

  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed',
    'nav', 'footer', 'aside', 'dialog', 'input', 'textarea', 'select', 'option', 'datalist', 'video', 'audio']);
  const SKIP_ROLES = new Set(['navigation', 'banner', 'contentinfo', 'complementary', 'search', 'menu', 'menubar',
    'dialog', 'alertdialog', 'textbox', 'combobox', 'listbox']);
  const AD = /(^|[\s_-])(ads?|advert|advertisement|sponsored|cookie-?(banner|consent|notice))($|[\s_-])/i;
  const MAX_CHARS = 200000;
  const deadline = Date.now() + 4000;

  function read(root) {
    const out = [];
    let size = 0;
    let cut = false;

    function add(s) { out.push(s); size += s.length; }

    function walk(node) {
      if (cut) return;
      if (size > MAX_CHARS || Date.now() > deadline) { cut = true; return; }
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.nodeValue.replace(/\s+/g, ' ');
        if (t) add(t);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const tag = node.localName;
      if (tag === 'br') { add('\n'); return; }
      if (SKIP.has(tag) || SKIP_ROLES.has(node.getAttribute('role'))) return;
      if (node.hidden || node.getAttribute('aria-hidden') === 'true') return;
      if (node.isContentEditable) return;
      if (tag === 'header' && !node.closest('main, article')) return;
      if (node !== document.body && AD.test(`${node.id} ${node.getAttribute('class') || ''}`)) return;

      const css = getComputedStyle(node);
      if (css.display === 'none' || css.opacity === '0') return;
      const hiddenText = css.visibility !== 'visible';
      const cell = css.display === 'table-cell';
      const block = !cell && !css.display.startsWith('inline') && css.display !== 'contents';

      if (block) add('\n');
      let kids = node.shadowRoot ? node.shadowRoot.childNodes : node.childNodes;
      if (tag === 'slot' && node.assignedNodes().length) kids = node.assignedNodes();
      for (const kid of kids) {
        if (hiddenText && kid.nodeType === Node.TEXT_NODE) continue;
        walk(kid);
      }
      if (cell) add(' | ');
      else if (block) add('\n');
      else if (css.display === 'inline-block' || css.display === 'inline-flex') add(' ');
    }

    walk(root);
    const text = out.join('').split('\n')
      .map((l) => l.replace(/\s+/g, ' ').replace(/( \| ?)+$/, '').trim())
      .filter(Boolean).join('\n');
    return { text, cut };
  }

  // Many sites include tidy facts for search engines (JSON-LD). They are often
  // cleaner than the visible text, so put them first.
  function facts() {
    const lines = [];
    const one = (v) => (Array.isArray(v) ? v[0] : v);
    const str = (v) => { v = one(v); v = v && typeof v === 'object' ? v.name : v; return v == null ? '' : String(v).replace(/\s+/g, ' ').slice(0, 160); };
    const visit = (o, depth) => {
      if (!o || typeof o !== 'object' || depth > 6 || lines.length >= 20) return;
      if (Array.isArray(o)) { o.forEach((x) => visit(x, depth + 1)); return; }
      const type = str(o['@type']);
      if (/Product|Offer$|Event|JobPosting|Recipe|Article|Book|Movie|Hotel|Restaurant|LocalBusiness|Course/.test(type)) {
        const offer = one(o.offers) ?? o;
        const price = offer.price ?? offer.lowPrice ?? one(offer.priceSpecification)?.price;
        const rate = o.aggregateRating;
        const row = [
          ['name', str(o.name ?? o.headline)], ['brand', str(o.brand)],
          ['price', price != null && price !== '' ? `${str(offer.priceCurrency)} ${str(price)}`.trim() : ''],
          ['availability', str(offer.availability).split('/').pop()],
          ['rating', rate?.ratingValue ? `${str(rate.ratingValue)}${rate.reviewCount ? ` from ${str(rate.reviewCount)} reviews` : ''}` : ''],
          ['company', str(o.hiringOrganization)], ['starts', str(o.startDate)], ['place', str(o.location)], ['published', str(o.datePublished)],
        ].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
        if (row.length > 1) lines.push(`[${type}] ${row.join('; ')}`);
        return;
      }
      for (const k of ['@graph', 'itemListElement', 'item', 'mainEntity']) if (o[k]) visit(o[k], depth + 1);
    };
    for (const s of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 20)) {
      try { visit(JSON.parse(s.textContent), 0); } catch { /* broken data is common */ }
    }
    return [...new Set(lines)].join('\n').slice(0, 3000);
  }

  if (!document.body) return { error: 'Empty page' };
  const articles = document.querySelectorAll('article');
  const main = document.querySelector('main, [role="main"]') || (articles.length === 1 ? articles[0] : null);
  const whole = read(document.body);
  let best = whole;
  if (main) {
    const part = read(main);
    // Some sites leave <main> almost empty, so only trust it when it holds real content.
    if (part.text.length > 200 && part.text.length > whole.text.length * 0.3) best = part;
  }
  const data = facts();
  return { title: document.title, url: location.href, text: data ? `${data}\n${best.text}` : best.text, cut: best.cut };
}
