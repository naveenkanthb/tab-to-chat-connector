const vscode = require('vscode');
const { createServer, readToken, PORT } = require('./server.js');
const { ask, status } = require('./client.js');

function activate(context) {
  const token = readToken();
  let server = null;
  let item;

  // Only one VS Code window runs the server. The others use it, and take over if it closes.
  const listen = () => new Promise((resolve) => {
    if (server) { resolve(true); return; }
    const s = createServer(token);
    s.once('error', () => resolve(false));
    s.listen(PORT, '127.0.0.1', () => { server = s; resolve(true); });
  });

  async function refresh() {
    await listen();
    const now = await status(token).catch(() => null);
    item.text = now?.connected ? '$(browser) Chrome tabs' : '$(debug-disconnect) Chrome tabs';
    item.tooltip = !now ? `Port ${PORT} is used by another program, so Tab to Chat Connector can't connect.`
      : now.connected ? 'Copilot can use your open Chrome tabs' : 'Not connected to Chrome. Click to connect.';
    return now;
  }

  item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50);
  item.name = 'Tab to Chat Connector';
  item.command = 'tabToChatConnector.connect';
  item.text = '$(debug-disconnect) Chrome tabs';
  item.show();
  refresh();
  const timer = setInterval(refresh, 10000);

  context.subscriptions.push(
    item,
    { dispose() { clearInterval(timer); server?.close(); server?.closeAllConnections(); } },
    vscode.commands.registerCommand('tabToChatConnector.connect', async () => {
      const now = await refresh();
      if (!now) { vscode.window.showErrorMessage(item.tooltip); return; }
      if (now.connected) { vscode.window.showInformationMessage('Connected to Chrome. In Copilot Chat, ask for something in your open tabs.'); return; }
      await vscode.env.clipboard.writeText(token);
      vscode.window.showInformationMessage('Connection code copied. In Chrome, open the Tab to Chat Connector panel, go to Settings and paste it into "Connection code".');
    }),
  );

  // Risky steps are shown here, because this is where the user is looking.
  async function confirm(card) {
    const rest = card.host && `Allow similar steps on ${card.host}`;
    const picked = await vscode.window.showWarningMessage(card.title, { modal: true, detail: card.detail }, 'Allow', ...(rest ? [rest] : []));
    return picked === 'Allow' ? 'yes' : picked && picked === rest ? 'rest' : 'no';
  }

  const plain = (text) => new vscode.MarkdownString().appendText(text);
  const tool = (name, prepare) => vscode.lm.registerTool(name, {
    prepareInvocation: (options) => prepare(options.input ?? {}),
    async invoke(options, cancel) {
      await listen();
      const text = await ask(token, name, options.input ?? {}, {
        confirm,
        onProgress: (t) => { item.text = `$(sync~spin) ${t.length > 50 ? `${t.slice(0, 49)}…` : t}`.replace(/\$\((?!sync~spin)/g, '('); },
        onCancel: (stop) => { if (cancel.isCancellationRequested) stop(); else cancel.onCancellationRequested(stop); },
      }).finally(refresh);
      return new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(text)]);
    },
  });

  context.subscriptions.push(
    tool('search_open_tabs', (i) => ({
      invocationMessage: 'Searching your open Chrome tabs',
      confirmationMessages: { title: 'Search your open Chrome tabs?', message: plain(`Request: ${i.request ?? ''}\n\nText from matching pages is shared with this chat. Private tabs are left out.`) },
    })),
    tool('list_open_tabs', () => ({
      invocationMessage: 'Listing your open Chrome tabs',
      confirmationMessages: { title: 'Use your open Chrome tabs?', message: plain('This chat will see their titles and addresses, and can then read them. Private tabs are left out. You are asked again before risky clicks.') },
    })),
    tool('use_open_tab', (i) => ({
      invocationMessage: { read: 'Reading a Chrome tab', click: 'Clicking in a Chrome tab', type: 'Typing in a Chrome tab', select: 'Choosing an option in a Chrome tab', scroll: 'Scrolling a Chrome tab', back: 'Going back in a Chrome tab' }[i.action] ?? 'Using a Chrome tab',
    })),
  );
}

module.exports = { activate, deactivate() {} };
