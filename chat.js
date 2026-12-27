// Runs on Claude, ChatGPT, Gemini and Microsoft Copilot. When a message names a site that is open,
// such as "best laptop from Amazon", or starts with "tabs:", pressing Enter first
// collects the information from that tab. It sends the message only if the user
// chose "Always send for me".
(() => {
  // After an update, the new copy tells the old one to leave.
  const LEAVE = 'tab-to-chat-connector-leave';
  document.dispatchEvent(new CustomEvent(LEAVE));
  const life = new AbortController();
  const on = { capture: true, signal: life.signal };
  document.addEventListener(LEAVE, () => { life.abort(); host.remove(); port?.disconnect(); }, { once: true, signal: life.signal });

  const PREFIX = /^\s*[/@]?tabs?\s*:\s*|^\s*[/@]tabs?\s+/i;
  const EDITOR = '[contenteditable="true"], [contenteditable="plaintext-only"], textarea';
  const SEND = /^((send|submit)( message| prompt)?|संदेश भेजें|भेजें)$/i;
  let enabled = false;
  let auto = false;
  let names = [];       // open sites, such as "amazon"
  let checkedAt = 0;
  let leaveAlone = '';  // a message the user wants to send as it is
  let port = null;
  let running = false;

  // ---------- The button and status card ----------
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  // Built without innerHTML or inline styles, which strict sites block.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host { all: initial; position: fixed; right: 16px; bottom: 88px; z-index: 2147483000; color-scheme: light dark; }
    * { box-sizing: border-box; font: 13px/1.45 system-ui, sans-serif; }
    [hidden] { display: none !important; }
    button { cursor: pointer; border-radius: 6px; padding: 7px 12px; border: 1px solid light-dark(#cfd6d3, #3d4542);
      background: light-dark(#fff, #232726); color: light-dark(#0c6b58, #7bd3bd); font-weight: 600; }
    button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
    #card { width: 290px; padding: 12px; border-radius: 8px; border: 1px solid light-dark(#cfd6d3, #3d4542);
      background: light-dark(#fff, #232726); color: light-dark(#1b211f, #e8ecea); box-shadow: 0 4px 16px #0003; }
    p { margin: 0; overflow-wrap: anywhere; } #more { margin-top: 6px; color: light-dark(#59635f, #a3ada9); font-size: 12px; }
    .error { color: light-dark(#a9261c, #ff9d92); } #row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  `);
  root.adoptedStyleSheets = [sheet];
  const make = (tag, id, text = '', kids = []) => {
    const e = Object.assign(document.createElement(tag), { id, textContent: text });
    if (tag === 'button') e.type = 'button';
    e.append(...kids);
    return e;
  };
  root.append(
    make('button', 'ask', 'From my tabs'),
    make('div', 'card', '', [
      make('p', 'say'), make('p', 'more'),
      make('div', 'row', '', [make('button', 'stop', 'Cancel'), make('button', 'plain', 'Send without tabs'), make('button', 'always', 'Always send for me'), make('button', 'copy', 'Copy result'), make('button', 'close', 'Close')]),
    ]),
  );
  const $ = (id) => root.getElementById(id);
  for (const id of ['ask', 'card', 'copy', 'close', 'plain', 'always']) $(id).hidden = true;
  $('ask').title = 'Replace the request in the message box with information from your open tabs';
  $('say').setAttribute('role', 'status');

  function card(text, { error = false, more = '', busy = false, output = '', plain = false, always = false } = {}) {
    $('ask').hidden = true;
    $('card').hidden = false;
    $('say').textContent = text;
    $('say').className = error ? 'error' : '';
    $('more').textContent = more;
    $('stop').hidden = !busy;
    $('close').hidden = busy;
    $('plain').hidden = !plain;
    $('always').hidden = !always;
    $('copy').hidden = !output;
    $('copy').onclick = async (e) => {
      if (!e.isTrusted) return;
      await navigator.clipboard.writeText(output).then(() => { $('say').textContent = 'Copied. Paste it into the message box.'; }, () => { $('say').textContent = 'Copy failed.'; });
    };
  }
  const close = () => { $('card').hidden = true; $('ask').hidden = !enabled; };

  // ---------- The request ----------
  const textOf = (box) => (box.localName === 'textarea' ? box.value : box.innerText);
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 8; };
  const findBox = () => [...document.querySelectorAll(EDITOR)].filter(visible)
    .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];

  // One slip in a longer name still counts, such as "amazom".
  function isSite(word) {
    const w = word.toLowerCase().replace(/^www\./, '').split('.')[0];
    return names.some((n) => {
      if (w === n) return true;
      if (n.length < 6 || w[0] !== n[0] || Math.abs(w.length - n.length) > 1) return false;
      let i = 0;
      while (i < w.length && w[i] === n[i]) i++;
      const a = w.slice(i);
      const b = n.slice(i);
      return a.slice(1) === b.slice(1) || a === b.slice(1) || a.slice(1) === b ||
        (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2));
    });
  }

  // Is this message a request for the extension?
  function wanted(text) {
    if (PREFIX.test(text)) return 'asked';
    const t = text.trim();
    if (!auto || !t || t.length > 400 || t === leaveAlone || t.includes('[[PAGE ')) return '';
    if (/\b(my|the|these|from|in|use|using|check|search)\s+(\w+\s+)?open(ed)?\s+tabs?\b|\bmy\s+tabs?\b|\btabs?\s+(is|are)\s+(already\s+)?open\b/i.test(t)) return 'noticed';
    for (const m of t.matchAll(/\b(?:on|from|in|at|via|using|through|check|search|open)\s+(?:the\s+|my\s+)?([a-z0-9][a-z0-9.-]*)/gi)) if (isSite(m[1])) return 'noticed';
    for (const m of t.matchAll(/([a-z0-9][a-z0-9.-]*)\s+(?:tab|site|website|page)\b/gi)) if (isSite(m[1])) return 'noticed';
    return '';
  }

  // Presses the chat's own Send button, once the site is ready for it.
  async function pressSend() {
    for (let i = 0; i < 50; i++) {
      const b = [...document.querySelectorAll('button')].filter((x) => visibleButton(x) &&
        (SEND.test((x.getAttribute('aria-label') ?? '').trim()) || x.dataset.testid === 'send-button')).at(-1);
      if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') { b.click(); return true; }
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }
  const visibleButton = (b) => { const r = b.getBoundingClientRect(); return r.width > 8 && r.height > 8; };

  function run(typed, how = 'asked') {
    const plain = how === 'noticed';
    const task = typed.replace(PREFIX, '').trim();
    if (!task) { card('Type what you need in the message box first, such as "best 16 GB laptop on Amazon".', { error: true }); return; }
    if (running) return;
    let steps = 0;
    try {
      port = chrome.runtime.connect({ name: 'chat' });
    } catch {
      card('The extension was updated. Reload this page and try again.', { error: true });
      return;
    }
    running = true;
    leaveAlone = '';
    card('Looking through your tabs...', { busy: true, plain });
    const end = () => { running = false; const p = port; port = null; p?.disconnect(); };
    port.onMessage.addListener((m) => {
      if (m.say) card(m.say, { busy: true, plain, more: $('more').textContent });
      if (m.step) { steps++; $('more').textContent = `${steps}. ${m.step}`; }
      if (m.done) { end(); finished(m); }
      if (m.error) { end(); card(m.error, { error: true, output: m.output, plain }); }
    });
    port.onDisconnect.addListener(() => {
      if (running) { running = false; port = null; card('The extension stopped. Try again.', { error: true }); }
    });
    port.postMessage({ task, typed });
  }

  async function finished(m) {
    const more = (m.facts ?? []).join(' ').replace(' See below.', '');
    // The site may have kept the request as text beside an attachment.
    leaveAlone = m.task;
    if (!m.send) { card(m.done, { more, always: m.canSend }); return; }
    card('Sending...', { more });
    if (await pressSend()) card('Sent with the information from your tabs.', { more });
    else card('Ready, but it could not press Send. Press Enter to send it.', { more });
  }

  // Only real key presses and clicks count, so a page's own code can't trigger this.
  const claim = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  addEventListener('keydown', (e) => {
    if (!enabled || !e.isTrusted || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const box = e.composedPath()[0]?.closest?.(EDITOR);
    const how = box && wanted(textOf(box));
    if (how) { claim(e); run(textOf(box), how); }
  }, on);
  addEventListener('click', (e) => {
    if (!enabled || !e.isTrusted) return;
    const b = e.composedPath()[0]?.closest?.('button');
    if (!b || !/send|submit|भेज/i.test(`${b.getAttribute('aria-label') ?? ''} ${b.dataset.testid ?? ''}`)) return;
    const box = findBox();
    const how = box && wanted(textOf(box));
    if (how) { claim(e); run(textOf(box), how); }
  }, on);
  $('ask').addEventListener('click', (e) => { if (e.isTrusted) { const box = findBox(); run(box ? textOf(box) : ''); } });
  $('stop').addEventListener('click', () => { running = false; const p = port; port = null; p?.disconnect(); close(); });
  $('close').addEventListener('click', close);
  $('plain').addEventListener('click', async (e) => {
    if (!e.isTrusted) return;
    const box = findBox();
    leaveAlone = box ? textOf(box).trim() : '';
    $('stop').click();
    if (!(await pressSend())) card('Press Enter to send your message.');
  });
  $('always').addEventListener('click', async (e) => {
    if (!e.isTrusted) return;
    await chrome.runtime.sendMessage({ type: 'always-send' }).catch(() => {});
    card('Sending...');
    if (await pressSend()) card('Sent. From now on it sends by itself. You can change this in the extension\'s Settings.');
    else card('Saved for next time. Press Enter to send this one.');
  });

  // ---------- Start ----------
  const show = (yes) => { enabled = yes; if ($('card').hidden) $('ask').hidden = !yes; };
  // Wait for the page to finish loading, so the button doesn't disturb how the site builds itself.
  const attach = () => {
    if (document.readyState === 'complete' && !life.signal.aborted && document.documentElement && !host.isConnected) document.documentElement.append(host);
  };
  const check = () => {
    checkedAt = Date.now();
    if (!chrome.runtime?.id) return;
    chrome.runtime.sendMessage({ type: 'enabled' }).then((r) => { auto = !!r?.auto; names = r?.names ?? []; show(!!r?.on); }, () => {});
  };
  // Keep the list of open sites fresh while the user types.
  addEventListener('input', () => { if (Date.now() - checkedAt > 5000) check(); }, on);
  addEventListener('load', attach, on);
  // Chat sites redraw their page, which can remove the button.
  const watch = new MutationObserver(attach);
  watch.observe(document, { childList: true });
  addEventListener('DOMContentLoaded', () => watch.observe(document.documentElement, { childList: true }), on);
  if (document.documentElement) watch.observe(document.documentElement, { childList: true });
  life.signal.addEventListener('abort', () => watch.disconnect());
  addEventListener('focus', () => { attach(); check(); }, on);
  attach();
  check();
})();
