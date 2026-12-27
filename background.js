// Opens the side panel, and answers requests typed in a chat (see chat.js).
import { chatName, parseUrl } from './lib/sites.js';
import { fixNames, pickTabs, siteNames } from './lib/pick.js';
import { gather, hasAccess, withTimeout } from './lib/run.js';
import { insertIntoChat } from './lib/insert.js';
import { loadSettings } from './lib/settings.js';
import { allReaders, closeLeftovers } from './lib/crawl.js';
import { startBridge } from './lib/bridge.js';

const openOnClick = () =>
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
chrome.runtime.onStartup.addListener(openOnClick);
openOnClick();
closeLeftovers();
startBridge();

// Chat tabs that were already open don't have the script yet.
chrome.runtime.onInstalled.addListener(async () => {
  openOnClick();
  const { matches, js } = chrome.runtime.getManifest().content_scripts[0];
  for (const t of await chrome.tabs.query({ url: matches })) {
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: js }).catch(() => {});
  }
});

async function answer(asked, typed, chat, signal, send) {
  const settings = await loadSettings();
  if (!settings.chatCommand) throw new Error('Asking from the chat is turned off in the extension\'s Settings.');
  if (settings.mode === 'api' && !settings.key) throw new Error('Add your API key in the extension\'s Settings, or choose My chat tab there.');
  // Actions need approval in the panel, so requests from a chat only read and search.
  if (settings.reach === 'act') settings.reach = 'links';

  const hidden = await allReaders();
  const open = (await chrome.tabs.query({})).filter((t) => t.id !== chat.id && !hidden.has(t.id));
  const task = fixNames(asked, open);
  const pick = pickTabs(task, open);
  if (pick.privateTab) throw new Error(`${parseUrl(pick.privateTab.url).hostname} is marked private. To use it, open the side panel and tick it yourself.`);
  if (!pick.tabs.length) throw new Error('No open tab can be read. Open the page you want to use and try again.');
  const access = await Promise.all(pick.tabs.map((t) => hasAccess(t.url)));
  if (!access.includes(true)) throw new Error('Click the extension icon and press Allow access first.');

  const { output, facts } = await gather({
    task, chosen: pick.tabs.filter((_, i) => access[i]), named: pick.named, auto: true, settings, signal,
    say: (text) => send({ say: text }), log: (text) => send({ step: text }),
  });
  if (signal.aborted) return;

  const now = await chrome.tabs.get(chat.id);
  if (!chatName(now.url)) throw new Error('The chat tab moved to another site.');
  const [frame] = await withTimeout(chrome.scripting.executeScript({
    target: { tabId: chat.id }, func: insertIntoChat, args: [output, { from: typed, to: task }],
  }), 20000);
  const r = frame?.result;
  if (r?.ok) send({ done: `${r.unsure ? 'Added, possibly as an attachment.' : 'Added to the message box.'} Check it, then press Enter.`, facts, task, canSend: !!r.replaced, send: !!r.replaced && settings.autoSubmit });
  else send({ error: `Could not fill the message box: ${r?.reason ?? 'the page did not respond'}.`, output });
}

chrome.runtime.onConnect.addListener((port) => {
  const { tab, frameId, url } = port.sender ?? {};
  if (port.name !== 'chat' || !tab || frameId !== 0 || !chatName(url)) return;
  let job = null;
  const send = (m) => { try { port.postMessage(m); } catch { /* the chat tab was closed */ } };

  port.onMessage.addListener(async (m) => {
    job?.abort();
    if (typeof m.task !== 'string' || !m.task.trim()) return;
    const mine = job = new AbortController();
    // Chrome stops an idle background worker after 30 seconds.
    const awake = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
    try {
      await answer(m.task.trim(), String(m.typed ?? ''), tab, mine.signal, (x) => { if (!mine.signal.aborted) send(x); });
    } catch (e) {
      if (!mine.signal.aborted) send({ error: e.message === 'timeout' ? 'The chat page did not respond.' : e.message });
    } finally { clearInterval(awake); }
  });
  port.onDisconnect.addListener(() => job?.abort());
});

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !chatName(sender.url)) return false;
  if (m?.type === 'enabled') {
    // The chat only learns the names of open sites, such as "amazon", and no private ones.
    Promise.all([loadSettings(), chrome.tabs.query({})]).then(([s, tabs]) =>
      reply({ on: s.chatCommand, names: s.chatCommand && s.autoDetect ? siteNames(tabs) : [], auto: s.autoDetect }));
    return true;
  }
  if (m?.type === 'always-send') {
    loadSettings().then((s) => chrome.storage.local.set({ settings: { ...s, autoSubmit: true } })).then(() => reply(true));
    return true;
  }
  return false;
});
