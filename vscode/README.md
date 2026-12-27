# Tab to Chat Connector for VS Code

Lets Copilot find and use information in the tabs you have open in Chrome. It doesn't use MCP or an API key. You need the Tab to Chat Connector Chrome extension as well.

## Connect

1. In VS Code, open the Command Palette and run **Tab to Chat Connector: Connect to Chrome**. This copies a connection code.
2. In Chrome, open the Tab to Chat Connector panel. In **Settings**, paste the code into **Connection code**.
3. Wait until the status bar in VS Code shows **Chrome tabs** without the disconnected icon. This can take 30 seconds.

## Use

Open Copilot Chat in **Agent** mode and ask normally:

- "Use my open tabs to find the best 16 GB laptop on Amazon"
- "#openTabs best 16 GB laptop on Amazon"
- "In my open Jira tab, find the ticket about login errors and fix it here"

VS Code asks before Copilot uses your tabs. Risky steps, such as Buy or Send, are asked every time. Passwords, codes and payment details are never filled in.

## Other tools

Tools that can run commands, such as Claude Code, can use:

```
node vscode/tabs.js "best 16 GB laptop on Amazon"
```

VS Code must be open, because it runs the connection.

## Privacy

- The connection stays on this computer (127.0.0.1, port 43117) and needs the code, which is stored in `~/.tab-to-chat-connector/code`. Web pages can't use it.
- Text from the pages it reads goes to the chat model you use in VS Code.
- Any program running under your user account could read the code and use the connection. To stop it, clear the code in Chrome.
