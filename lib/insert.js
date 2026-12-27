// Runs INSIDE the chat page, so it must be self-contained.
// Adds text to the message box. It never presses Enter or clicks Send.
// With swap { from, to }, the text replaces a request typed there. If the site
// turns the text into an attachment instead, the request becomes `to`.
export async function insertIntoChat(text, swap = null) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 40 && r.height > 8 && getComputedStyle(el).visibility === 'visible';
  };
  const usable = (el) => visible(el) && !el.disabled && !el.readOnly;

  const known = ['#prompt-textarea', 'div.ProseMirror[contenteditable="true"]', 'rich-textarea .ql-editor'];
  const general = '[contenteditable="true"], [contenteditable="plaintext-only"], textarea';

  function findBox() {
    for (const s of known) {
      const el = [...document.querySelectorAll(s)].find(usable);
      if (el) return el;
    }
    // Chat boxes sit at the bottom of the page, so take the lowest one.
    return [...document.querySelectorAll(general)].filter(usable)
      .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
  }

  let box = findBox();
  for (let i = 0; !box && i < 10; i++) { await wait(200); box = findBox(); }
  if (!box) return { ok: false, reason: 'no message box was found' };

  const isField = box.localName === 'textarea';
  const content = () => (isField ? box.value : box.textContent);
  const squash = (s) => s.replace(/\s+/g, '');
  // Replace only if the box still holds the request. The user may have typed more.
  const replace = !!swap && squash(content()) === squash(swap.from);
  const before = replace ? '' : content();
  const start = content();
  const goal = squash(text);
  const arrived = () => {
    const now = squash(content());
    if (replace && now.startsWith(squash(swap.from))) return false;
    return now.length >= squash(before).length + goal.length * 0.98 &&
      now.includes(goal.slice(0, 40)) && now.includes(goal.slice(-40));
  };

  box.focus();
  if (isField) {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    set.call(box, before ? `${before}\n\n${text}` : text);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    await wait(150);
    return arrived() ? { ok: true, replaced: replace } : { ok: false, reason: 'the message box did not accept the text' };
  }

  const sel = getSelection();
  sel.selectAllChildren(box);
  if (!replace) sel.collapseToEnd();
  await wait(50);

  // A paste event keeps line breaks in rich editors (ProseMirror, Quill, Lexical).
  const data = new DataTransfer();
  data.setData('text/plain', text);
  const handled = !box.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  await wait(400);
  if (arrived()) return { ok: true, replaced: replace };
  // The page took the paste itself, for example by turning long text into an attachment.
  if (handled) {
    if (replace && squash(content()) === squash(swap.from)) {
      sel.selectAllChildren(box);
      await wait(50);
      document.execCommand('insertText', false, swap.to);
    }
    return { ok: true, unsure: true, replaced: replace };
  }

  if (content() === start) {
    document.execCommand('insertText', false, text);
    await wait(300);
    if (arrived()) return { ok: true, replaced: replace };
  }
  return { ok: false, reason: 'the message box did not accept the text' };
}
