import { chatName, isPrivate, blockedReason, originPattern, parseUrl } from './lib/sites.js';
import { DEFAULTS, loadSettings } from './lib/settings.js';
import { gather, hasAccess, withTimeout } from './lib/run.js';
import { fixNames, pickTabs } from './lib/pick.js';
import { insertIntoChat } from './lib/insert.js';
import { allReaders, closeReaders } from './lib/crawl.js';
import { runAgent } from './lib/agent.js';

const $ = (id) => document.getElementById(id);
const ALL_SITES = { origins: ['https://*/*', 'http://*/*'] };

let settings = { ...DEFAULTS };
let tabs = [];               // every open tab except this extension
const picks = new Map();     // tabId -> { origin, on }
let chatId = null;           // chosen chat tab, or null for "copy only"
let chatPicked = false;      // true once the user has chosen
let job = null;              // AbortController while running

// ---------- Status ----------

function say(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

// ---------- Tab list ----------

const originOf = (url) => parseUrl(url)?.origin ?? '';
const skipReason = (t) => blockedReason(t.url) ?? (t.discarded ? 'Sleeping' : null);
const isPicked = (t) => t.id !== chatId && !skipReason(t) && !!picks.get(t.id)?.on;

async function refreshTabs() {
  const hidden = await allReaders();
  tabs = (await chrome.tabs.query({})).filter((t) => !t.url?.startsWith(location.origin) && !hidden.has(t.id));
  const ids = new Set(tabs.map((t) => t.id));
  for (const id of picks.keys()) if (!ids.has(id)) picks.delete(id);

  for (const t of tabs) {
    const origin = originOf(t.url);
    // A tab that moved to another site goes back to its default, so a ticked
    // tab can't silently become a ticked bank page.
    if (picks.get(t.id)?.origin !== origin) {
      picks.set(t.id, { origin, on: !isPrivate(t.url) && !chatName(t.url) });
    }
  }

  if (chatId !== null && !ids.has(chatId)) { chatId = null; chatPicked = false; }
  if (!chatPicked) {
    chatId = tabs.filter((t) => chatName(t.url))
      .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0]?.id ?? null;
  }
  drawChat();
  drawTabs();
}

function drawChat() {
  const select = $('chat');
  const usable = tabs.filter((t) => !blockedReason(t.url));
  const option = (t) => el('option', { value: t.id, textContent: `${chatName(t.url) ?? parseUrl(t.url).hostname}: ${t.title || 'Untitled'}` });
  const chats = usable.filter((t) => chatName(t.url));
  const rest = usable.filter((t) => !chatName(t.url));
  select.replaceChildren(el('option', { value: '', textContent: 'No chat tab, I will copy it' }));
  if (chats.length) select.append(el('optgroup', { label: 'AI chats' }, ...chats.map(option)));
  if (rest.length) select.append(el('optgroup', { label: 'Other tabs' }, ...rest.map(option)));
  select.value = chatId ?? '';
}

function drawTabs() {
  const list = $('tabs');
  const focused = document.activeElement?.dataset?.tab;
  const scroll = list.scrollTop;
  const q = $('search').value.trim().toLowerCase();
  const shown = tabs.filter((t) => t.id !== chatId && `${t.title} ${t.url}`.toLowerCase().includes(q));

  list.replaceChildren(...shown.map((t) => {
    const reason = skipReason(t);
    const tag = reason ?? (isPrivate(t.url) ? 'Private' : chatName(t.url) ? 'AI chat' : '');
    const box = el('input', { type: 'checkbox', checked: isPicked(t), disabled: !!reason });
    box.dataset.tab = t.id;
    box.addEventListener('change', () => { picks.get(t.id).on = box.checked; drawRun(); });
    const label = el('label', { title: t.title || '', className: reason ? 'off' : '' }, box,
      el('span', { className: 'what' },
        el('span', { className: 'name', textContent: t.title || 'Untitled' }),
        el('span', { className: 'host', textContent: parseUrl(t.url)?.hostname || t.url || '' })));
    if (tag) label.append(el('span', { className: 'tag', textContent: tag }));
    return el('li', {}, label);
  }));
  if (!shown.length) {
    list.append(el('li', { className: 'empty', textContent: q ? 'No tabs match your search.' : 'Open the pages you want to use, and they will appear here.' }));
  }
  list.scrollTop = scroll;
  if (focused) list.querySelector(`[data-tab="${focused}"]`)?.focus();
  drawRun();
}

function drawRun() {
  const n = tabs.filter(isPicked).length;
  $('run').textContent = n && !settings.auto ? `Run on ${n} ${n === 1 ? 'tab' : 'tabs'}` : 'Run';
}

let timer;
const refreshSoon = () => { clearTimeout(timer); timer = setTimeout(refreshTabs, 200); };
for (const e of ['onCreated', 'onUpdated', 'onRemoved', 'onReplaced', 'onActivated']) chrome.tabs[e].addListener(refreshSoon);

$('search').addEventListener('input', drawTabs);
$('chat').addEventListener('change', () => {
  chatId = $('chat').value ? Number($('chat').value) : null;
  chatPicked = true;
  drawTabs();
});
$('all').addEventListener('click', () => {
  for (const t of tabs) if (!isPrivate(t.url)) picks.get(t.id).on = true;
  drawTabs();
});
$('none').addEventListener('click', () => {
  for (const p of picks.values()) p.on = false;
  drawTabs();
});

// ---------- Settings ----------

function drawSettings() {
  document.querySelector(`[name=mode][value=${settings.mode}]`).checked = true;
  for (const k of ['bridgeToken', 'key', 'workspace', 'model', 'perTab', 'total', 'maxSteps', 'maxPages']) $(k).value = settings[k];
  document.querySelector(`[name=reach][value=${settings.reach}]`).checked = true;
  for (const k of ['otherSites', 'autoSend', 'auto', 'chatCommand', 'autoDetect', 'autoSubmit', 'bridgeActs']) $(k).checked = settings[k];
  $('pick').hidden = settings.auto;
  drawRun();
  $('api-fields').hidden = settings.mode !== 'api' && settings.reach !== 'act';
}

function saveSettings() {
  const number = (id) => {
    const n = Math.round(Number($(id).value)) || DEFAULTS[id];
    return Math.min(Number($(id).max), Math.max(Number($(id).min), n));
  };
  settings = {
    ...settings,
    auto: $('auto').checked,
    chatCommand: $('chatCommand').checked,
    autoDetect: $('autoDetect').checked,
    autoSubmit: $('autoSubmit').checked,
    bridgeToken: $('bridgeToken').value.trim(),
    bridgeActs: $('bridgeActs').checked,
    mode: document.querySelector('[name=mode]:checked').value,
    key: $('key').value.trim(),
    workspace: $('workspace').value.trim(),
    model: $('model').value.trim() || DEFAULTS.model,
    perTab: number('perTab'),
    total: number('total'),
    reach: document.querySelector('[name=reach]:checked').value,
    maxPages: number('maxPages'),
    otherSites: $('otherSites').checked,
    autoSend: $('autoSend').checked,
    maxSteps: number('maxSteps'),
  };
  drawSettings();
  return chrome.storage.local.set({ settings });
}

$('settings').addEventListener('change', saveSettings);
$('auto').addEventListener('change', saveSettings);
for (const r of document.querySelectorAll('[name=reach]')) r.addEventListener('change', saveSettings);
$('forget').addEventListener('click', async () => { $('key').value = ''; await saveSettings(); say('API key removed.'); });
$('grant').addEventListener('click', async () => {
  const ok = await chrome.permissions.request(ALL_SITES).catch(() => false);
  say(ok ? 'All sites allowed.' : 'Nothing changed. Chrome will ask for each new site.');
  drawSetup();
});

// Asks for everything once, up front. Skipping it is fine: Run asks per site instead.
async function drawSetup() {
  $('setup').hidden = settings.askEachTime || await chrome.permissions.contains(ALL_SITES);
}
$('setup-yes').addEventListener('click', async () => {
  const ok = await chrome.permissions.request(ALL_SITES).catch(() => false);
  say(ok ? 'Ready. Type your task and press Run.' : 'Access was not allowed. You can try again, or choose Ask each time.', !ok);
  drawSetup();
  if (ok) $('task').focus();
});
$('setup-no').addEventListener('click', () => {
  settings.askEachTime = true;
  chrome.storage.local.set({ settings });
  drawSetup();
});
$('revoke').addEventListener('click', async () => {
  const { origins = [] } = await chrome.permissions.getAll();
  if (origins.length) await chrome.permissions.remove({ origins });
  say('Site access removed. Chrome will ask again next time.');
});

// ---------- Run ----------

function busy(on) {
  $('run').disabled = on;
  $('cancel').hidden = !on;
  $('send').hidden = on || $('result').hidden || chatId === null;
}

$('run').addEventListener('click', async () => {
  const task = fixNames($('task').value.trim(), tabs);
  const ticked = tabs.filter(isPicked);
  const pick = pickTabs(task, settings.auto ? tabs.filter((t) => t.id !== chatId) : ticked);
  const chosen = settings.auto || pick.tabs.length && pick.named ? pick.tabs : ticked;
  if (!task) { say('Type a task first.', true); $('task').focus(); return; }
  if (!chosen.length && settings.auto) {
    say(pick.privateTab
      ? `${parseUrl(pick.privateTab.url).hostname} is marked private. To use it, turn off Find the right tabs for me and tick it yourself.`
      : 'No open tab can be read. Open the page you want to use and try again.', true);
    return;
  }
  if (!chosen.length) { say('Tick at least one tab to read.', true); return; }
  const usesApi = settings.reach === 'act' || settings.mode === 'api';
  if (usesApi && !settings.key) {
    $('settings').open = true; $('key').focus();
    say(settings.reach === 'act'
      ? 'Click and type with AI needs an Anthropic API key. Add it in Settings, or choose Search and follow links.'
      : 'Add your API key in Settings, or switch to My chat tab.', true); return;
  }

  // Chrome only accepts this request directly after a click, so it must come first.
  const follow = settings.reach === 'links';
  const origins = [...new Set(chosen.map((t) => originPattern(t.url)))];
  if (follow) {
    // Sites often spread over subdomains, such as www. and m.
    for (const t of chosen) {
      const u = parseUrl(t.url);
      if (!isPrivate(t.url) && /\.[a-z]{2,}$/i.test(u.hostname)) origins.push(`${u.protocol}//*.${u.hostname.replace(/^www\./, '')}/*`);
    }
    if (settings.otherSites) origins.push(...ALL_SITES.origins);
  }
  const chatTab = tabs.find((t) => t.id === chatId);
  if (usesApi) origins.push('https://api.anthropic.com/*');
  if (settings.autoSend && chatTab) origins.push(originPattern(chatTab.url));
  const asking = chrome.permissions.request({ origins }).catch(() => false);

  const mine = job = new AbortController();
  const stopped = () => mine.signal.aborted;
  $('result').hidden = true;
  $('steps-box').hidden = true;
  busy(true);
  say('Waiting for Chrome permission...');

  try {
    await asking;
    if (stopped()) return;
    if (settings.reach === 'act') { await act(task, chosen, mine); return; }
    const { output, facts, lines } = await gather({
      task, chosen, named: pick.named, auto: settings.auto, settings, signal: mine.signal, say,
      startSteps: () => { $('steps').replaceChildren(); $('steps-box').hidden = false; }, log: addStep,
    });
    show(output, facts, lines);
    await finish(mine);
  } catch (e) {
    if (!stopped()) say(e.message, true);
  } finally {
    // A cancelled run must not reset the buttons of a newer one.
    if (job === mine) { job = null; busy(false); }
  }
});

function show(text, facts, lines) {
  $('preview').value = text;
  $('summary').textContent = facts.join(' ');
  $('report').replaceChildren(...lines.map((l) => el('li', { textContent: l })));
  $('report-box').hidden = !lines.length;
  $('result').hidden = false;
  $('result').scrollIntoView({ block: 'start' });
}

// The result goes into the chat box, but sending it is always up to the user.
async function finish(mine) {
  if (chatId === null) { say('Ready. Check it, then press Copy.'); return; }
  const chat = tabs.find((t) => t.id === chatId);
  if (settings.autoSend && !mine.signal.aborted && chat && await hasAccess(chat.url)) await sendToChat();
  else say('Ready. Check it, then send it to your chat.');
}

// ---------- Click and type ----------

let answerAsk = null;

function confirmStep({ title, detail, why, origin, canRemember }) {
  return new Promise((resolve) => {
    $('ask-title').textContent = title;
    $('ask-detail').textContent = [detail && `${detail}`.replace(/\.?$/, '.'), why].filter(Boolean).join(' ');
    $('ask-rest').hidden = !canRemember;
    $('ask-rest').textContent = canRemember ? `Allow steps like this on ${canRemember} until it finishes` : '';
    $('ask').hidden = false;
    say('Waiting for you.');
    $('ask-no').focus();
    answerAsk = async (answer) => {
      answerAsk = null;
      $('ask').hidden = true;
      say('Working...');
      // Chrome's own prompt has to open directly from this click.
      if (answer !== 'no' && origin && !(await chrome.permissions.request({ origins: [origin] }).catch(() => false))) answer = 'no';
      resolve(answer);
    };
  });
}
$('ask-yes').addEventListener('click', () => answerAsk?.('yes'));
$('ask-rest').addEventListener('click', () => answerAsk?.('rest'));
$('ask-no').addEventListener('click', () => answerAsk?.('no'));

function addStep(s) {
  $('steps').append(el('li', { textContent: s }));
  $('steps').lastChild.scrollIntoView({ block: 'nearest' });
}

async function act(task, chosen, mine) {
  const allowed = [];
  const lines = [];
  for (const t of chosen) {
    if (await hasAccess(t.url)) allowed.push(t); else lines.push(`Skipped: ${t.title}: you did not allow access to this site`);
  }
  if (!allowed.length) throw new Error('Chrome access was not allowed for any ticked tab.');
  $('steps').replaceChildren();
  $('steps-box').hidden = false;
  say('Working...');
  const r = await runAgent({
    task, tabs: allowed, settings, signal: mine.signal, confirm: confirmStep,
    log: (s) => { if (!mine.signal.aborted) addStep(s); },
  });
  if (mine.signal.aborted) return;
  const facts = [`Used ${r.used.length} ${r.used.length === 1 ? 'page' : 'pages'}.`];
  if (r.limited) facts.push('It reached the step limit, so the task may be unfinished.');
  else if (r.cut) facts.push('The answer was cut short.');
  show(r.text, facts, [...lines, ...r.used.map((p) => `Read: ${p.title}`)]);
  await finish(mine);
}

$('cancel').addEventListener('click', () => {
  job?.abort();
  answerAsk?.('no');
  job = null;
  busy(false);
  say('Cancelled.');
});

// ---------- Result ----------

async function copy(text) {
  try { window.focus(); await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

$('copy').addEventListener('click', async () => {
  say(await copy($('preview').value) ? 'Copied.' : 'Copy failed. Select the text and copy it yourself.');
});

$('send').addEventListener('click', sendToChat);

async function sendToChat() {
  const text = $('preview').value.trim();
  const tab = tabs.find((t) => t.id === chatId);
  if (!text) { say('There is nothing to send.', true); return; }
  if (!tab) { say('That chat tab is closed. Choose another.', true); return; }

  const asking = chrome.permissions.request({ origins: [originPattern(tab.url)] }).catch(() => false);
  $('send').disabled = true;
  let problem;
  try {
    if (!(await asking)) {
      problem = 'you did not allow access to that site';
    } else {
      const now = await chrome.tabs.get(tab.id);
      if (originOf(now.url) !== originOf(tab.url)) throw new Error('the chat tab moved to another site');
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      const [frame] = await withTimeout(chrome.scripting.executeScript({
        target: { tabId: tab.id }, func: insertIntoChat, args: [text],
      }), 20000);
      const r = frame?.result;
      if (r?.ok) {
        say(r.unsure
          ? 'Added to the chat, possibly as an attachment. Check the message box, then press Enter there.'
          : 'Added to your chat. Check it, then press Enter there.');
        return;
      }
      problem = r?.reason ?? 'the page did not respond';
    }
  } catch (e) {
    problem = e.message === 'timeout' ? 'the page did not respond' : e.message;
  } finally {
    $('send').disabled = false;
  }
  const copied = await copy(text);
  say(`Could not add it to the chat: ${problem}. ${copied ? 'It is copied, so paste it there yourself.' : 'Press Copy, then paste it there yourself.'}`, true);
}

// ---------- Start ----------

const BRIDGE = {
  off: 'Not connected. In the Claude app, ask Claude to "connect to Chrome". In VS Code, run "Tab to Chat Connector: Connect to Chrome".',
  on: 'Connected.',
  waiting: 'Waiting for VS Code or the Claude app. Is one of them open, with Tab to Chat Connector installed?',
  refused: 'This code was not accepted. Copy it again.',
};
async function drawBridge() {
  const { bridge = 'off' } = await chrome.storage.session.get('bridge');
  $('bridge-state').textContent = BRIDGE[settings.bridgeToken ? bridge : 'off'] ?? '';
}
chrome.storage.session.onChanged.addListener(drawBridge);
$('bridgeToken').addEventListener('change', drawBridge);

// Closing the panel mid-run must not leave background tabs behind.
addEventListener('pagehide', closeReaders);

$('chat').addEventListener('change', () => { if (!job) busy(false); });
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
settings = await loadSettings();
drawSettings();
await refreshTabs();
drawSetup();
drawBridge();
