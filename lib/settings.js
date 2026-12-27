// Settings live in this Chrome profile and are shared by the panel and the chat command.
export const DEFAULTS = {
  mode: 'chat', key: '', workspace: '', model: 'claude-sonnet-5-6', perTab: 6000, total: 30000,
  reach: 'links', maxPages: 10, otherSites: false, autoSend: true, maxSteps: 25, auto: true, askEachTime: false, chatCommand: true, autoDetect: true, autoSubmit: false, bridgeToken: '', bridgeActs: true,
};

export async function loadSettings() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  const all = { ...DEFAULTS, ...settings };
  // Version 1.1 stored this choice as a checkbox.
  if (settings.act && !settings.reach) all.reach = 'act';
  return all;
}
