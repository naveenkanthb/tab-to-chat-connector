#!/usr/bin/env node
// For tools that can run commands, such as Claude Code:
//   node vscode/tabs.js "best 16 GB laptop on Amazon"
// VS Code must be open, because it runs the connection to Chrome.
const { readToken } = require('./server.js');
const { ask } = require('./client.js');

const request = process.argv.slice(2).join(' ').trim();
if (!request) {
  console.error('Usage: node tabs.js "what to find in the open Chrome tabs"');
  process.exit(2);
}
ask(readToken(), 'search_open_tabs', { request }, { onProgress: (t) => console.error(t) }).then(
  (text) => console.log(text),
  (e) => {
    console.error(e.code === 'ECONNREFUSED' ? 'VS Code is not open, or its Tab to Chat Connector extension is not installed.' : e.message);
    process.exitCode = 1;
  },
);
