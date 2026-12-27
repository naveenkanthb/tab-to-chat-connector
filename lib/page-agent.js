// Runs INSIDE the web page in the extension's isolated world, so it must be
// self-contained. The page itself can't see or change its state.
//   read              -> page text with numbered controls, e.g. [e12 button: Next]
//   describe {ref}    -> facts about one control, and outlines it for the user
//   act {ref, fp, ..} -> click, type or select, only if the control is unchanged
//   unmark            -> removes the outline
export async function pageAgent(cmd, arg = {}) {
  const S = globalThis.__tabTask ??= { n: 0, els: new Map(), ids: new WeakMap(), mark: null };
  const tidy = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const FIELD = 'input:not([type=button], [type=submit], [type=reset], [type=image], [type=checkbox], [type=radio]), textarea, select';
  const CONTROL = 'a[href], button, input:not([type=hidden]), textarea, select, summary, [onclick], [contenteditable=""], [contenteditable="true"], ' +
    ['button', 'link', 'tab', 'menuitem', 'checkbox', 'radio', 'switch', 'option', 'combobox', 'textbox', 'searchbox']
      .map((r) => `[role="${r}"]`).join(', ');

  function labelOf(el) {
    const aria = tidy(el.getAttribute('aria-label')) ||
      tidy((el.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => (id && document.getElementById(id)?.textContent) || '').join(' '));
    let seen;
    if (el.matches(FIELD) || el.isContentEditable) {
      seen = tidy([...(el.labels ?? [])].map((l) => l.innerText).join(' ')) || tidy(el.getAttribute('placeholder'));
    } else if (el.localName === 'input') {
      seen = /^(button|submit|reset)$/.test(el.type) ? tidy(el.value) || el.type : tidy([...(el.labels ?? [])].map((l) => l.innerText).join(' '));
    } else {
      seen = tidy(el.innerText) || tidy(el.querySelector('img[alt]')?.alt) || tidy(el.querySelector('svg title')?.textContent);
    }
    // Show both names when they differ, so a page can't hide one behind the other.
    if (seen && aria && !seen.toLowerCase().includes(aria.toLowerCase())) return `${seen} (${aria})`;
    return seen || aria || tidy(el.getAttribute('title')) || (el.matches(FIELD) ? tidy(el.getAttribute('name')) : '');
  }

  function kindOf(el) {
    const role = el.getAttribute('role');
    if (el.localName === 'select') return 'dropdown';
    if (el.localName === 'input') {
      if (/^(checkbox|radio)$/.test(el.type)) return `${el.type}, ${el.checked ? 'on' : 'off'}`;
      if (/^(button|submit|reset|image)$/.test(el.type)) return 'button';
      return 'field';
    }
    if (el.localName === 'textarea' || el.isContentEditable) return 'field';
    if (role) return role;
    if (el.localName === 'a') return 'link';
    return 'button';
  }

  function refOf(el) {
    let id = S.ids.get(el);
    if (!id) { id = `e${++S.n}`; S.ids.set(el, id); }
    S.els.set(id, new WeakRef(el));
    return id;
  }

  function facts(el) {
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    const form = el.form ?? el.closest('form');
    const a = el.closest('a[href]');
    const search = type === 'search' || el.getAttribute('role') === 'searchbox' || !!el.closest('[role="search"], search') ||
      /\bsearch\b/i.test(`${form?.getAttribute('action') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('placeholder') ?? ''}`);
    const f = {
      kind: kindOf(el), label: labelOf(el).slice(0, 300), type,
      name: `${el.getAttribute('name') ?? ''} ${el.id}`.trim(),
      autocomplete: el.getAttribute('autocomplete') ?? '',
      href: a?.href ?? '', download: !!a?.hasAttribute('download'),
      submits: !!form && ((el.localName === 'button' && el.type === 'submit') || (el.localName === 'input' && /^(submit|image)$/.test(type))),
      search: search && (form?.method ?? 'get') === 'get',
      reveals: el.localName === 'summary' || el.getAttribute('role') === 'tab' || el.hasAttribute('aria-expanded'),
      pageUrl: location.href,
    };
    f.fp = JSON.stringify([f.kind.split(',')[0], f.label, f.type, f.name, f.href]);
    return f;
  }

  function unmark() {
    if (!S.mark) return;
    const el = S.mark.el;
    el.style.outline = S.mark.outline; el.style.outlineOffset = S.mark.offset;
    if (!el.getAttribute('style')) el.removeAttribute('style');
    S.mark = null;
  }

  if (cmd === 'unmark') { unmark(); return { ok: true }; }

  if (cmd === 'read') {
    if (document.contentType === 'application/pdf') return { error: 'This is a PDF, which cannot be read.' };
    if (!document.body) return { error: 'The page is empty.' };
    const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed', 'video', 'audio', 'datalist']);
    const deadline = Date.now() + 4000;
    const out = [];
    let size = 0;
    const add = (s) => { out.push(s); size += s.length; };

    const walk = (node, inPointer) => {
      if (size > 200000 || Date.now() > deadline) return;
      if (node.nodeType === Node.TEXT_NODE) { add(node.nodeValue.replace(/\s+/g, ' ')); return; }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.localName;
      if (tag === 'br') { add('\n'); return; }
      if (SKIP.has(tag) || node.hidden || node.getAttribute('aria-hidden') === 'true') return;
      const css = getComputedStyle(node);
      if (css.display === 'none') return;
      if (css.opacity === '0' && tag !== 'input') return;
      const shown = css.visibility === 'visible';
      const cell = css.display === 'table-cell';
      const block = !cell && !css.display.startsWith('inline') && css.display !== 'contents';
      if (block) add('\n');

      const pointer = css.cursor === 'pointer';
      const control = shown && (node.matches(CONTROL) || (pointer && !inPointer && tag !== 'label' && !node.querySelector(CONTROL)));
      let done = false;
      if (control) {
        const label = labelOf(node);
        const extra = node.disabled || node.getAttribute('aria-disabled') === 'true' ? ', disabled' : '';
        const id = refOf(node);
        const field = node.matches(FIELD) || node.isContentEditable;
        // Say whether a field is filled, never what is in it.
        const state = field && tag !== 'select' ? ((node.isContentEditable ? node.textContent.trim() : node.value) ? ', filled' : ', empty') : '';
        const simple = field || tag === 'input' || (label.length <= 120 && !node.querySelector(CONTROL));
        if (simple) {
          const options = tag === 'select' ? ` {${[...node.options].slice(0, 30).map((o) => tidy(o.label)).join(' / ')}}` : '';
          add(` [${id} ${kindOf(node)}${state}${extra}: ${label || 'no name'}${options}] `);
          done = true;
        } else add(` [${id} ${kindOf(node)}${extra}] `);
      }
      if (!done) {
        let kids = node.shadowRoot ? node.shadowRoot.childNodes : node.childNodes;
        if (tag === 'slot' && node.assignedNodes().length) kids = node.assignedNodes();
        for (const k of kids) if (shown || k.nodeType !== Node.TEXT_NODE) walk(k, pointer);
      }
      if (cell) add(' | ');
      else if (block) add('\n');
    };
    walk(document.body, false);
    const text = out.join('').split('\n').map(tidy).filter((l) => l && l !== '|').join('\n');
    return { title: document.title, url: location.href, text };
  }

  const el = S.els.get(arg.ref)?.deref();
  if (!el?.isConnected) return { error: 'That control is no longer on the page. Read the tab again.' };

  if (cmd === 'describe') {
    unmark();
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    S.mark = { el, outline: el.style.outline, offset: el.style.outlineOffset };
    el.style.outline = '3px solid #e07b00'; el.style.outlineOffset = '2px';
    return facts(el);
  }

  // act
  unmark();
  if (facts(el).fp !== arg.fp) return { error: 'That control changed, so nothing was done. Read the tab again.' };
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return { error: 'That control is disabled.' };
  const fire = (Type, name, init = {}) => el.dispatchEvent(new Type(name, { bubbles: true, cancelable: true, composed: true, view: window, ...init }));

  if (arg.action === 'click') {
    // Keep links in this tab, where the user can see them and go back.
    const a = el.closest('a[href]');
    const target = a?.getAttribute('target');
    if (target) a.setAttribute('target', '_self');
    const box = el.getBoundingClientRect();
    const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, button: 0 };
    fire(PointerEvent, 'pointerdown', at); fire(MouseEvent, 'mousedown', at);
    el.focus?.({ preventScroll: true });
    fire(PointerEvent, 'pointerup', at); fire(MouseEvent, 'mouseup', at);
    el.click();
    if (target) a.setAttribute('target', target);
    return { ok: true };
  }

  if (arg.action === 'select') {
    if (el.localName !== 'select') return { error: 'That is not a dropdown. Try clicking it.' };
    const want = tidy(arg.text).toLowerCase();
    const o = [...el.options].find((x) => tidy(x.label).toLowerCase() === want) ??
      [...el.options].find((x) => tidy(x.label).toLowerCase().includes(want));
    if (!o || !want) return { error: 'The dropdown has no such option.' };
    el.value = o.value;
    fire(Event, 'input'); fire(Event, 'change');
    return { ok: true };
  }

  el.focus();
  if (el.isContentEditable) {
    getSelection().selectAllChildren(el);
    document.execCommand('insertText', false, arg.text);
    await wait(100);
    if (!tidy(el.textContent).includes(tidy(arg.text).slice(0, 40))) return { error: 'The field did not accept the text.' };
  } else if (el.localName === 'input' || el.localName === 'textarea') {
    if (el.readOnly) return { error: 'That field is read-only.' };
    const proto = el.localName === 'input' ? HTMLInputElement : HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, arg.text);
    fire(InputEvent, 'input', { inputType: 'insertText', data: arg.text }); fire(Event, 'change');
    if (arg.text && !el.value) return { error: 'The field did not accept that value.' };
  } else return { error: 'That is not a text field.' };
  if (arg.enter) {
    const key = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 };
    const go = fire(KeyboardEvent, 'keydown', key);
    if (go) fire(KeyboardEvent, 'keypress', key);
    fire(KeyboardEvent, 'keyup', key);
    if (go && el.form && el.localName === 'input') el.form.requestSubmit();
  }
  return { ok: true };
}
