# Tab to Chat Connector

A Chrome extension that turns your open tabs into an answer. Type a task such as "find the cheapest laptop with 16 GB RAM". It reads the tabs you ticked, keeps the parts that match, and puts the result in your Claude, ChatGPT or Gemini message box.

It works with any website and any AI chat, and it doesn't need an API key. If you want, it can also search the sites you have open and follow links to find more.

You press Enter in the chat yourself, unless you choose to have it sent for you.

## Install

Works on Mac, Windows and Linux. You need Chrome 123 or later.

1. On this GitHub page, open `release/tab-to-chat-connector.zip` and press the download button.
2. Unzip it and move the folder somewhere permanent, such as Documents. Chrome runs the extension from there.
3. Open `chrome://extensions` in Chrome and turn on **Developer mode** (top right).
4. Choose **Load unpacked** and select the `chrome-extension` folder.
5. Pin **Tab to Chat Connector** from the puzzle-piece menu.

The same zip holds the add-ons for VS Code and the Claude app, and `INSTALL.txt`, a guide for all three. To update, replace the files and press the reload icon on `chrome://extensions`.

## Use

1. Open the pages you want to use, plus your AI chat.
2. Click the extension icon to open the side panel.
3. The first time, press **Allow access** and confirm Chrome's prompt. If you choose **Ask each time**, Chrome asks for each new site instead.
4. Type your task and press **Run**. Name a site, as in "find the best 16 GB laptop on Amazon", and it uses that open tab.
5. The result appears in your chat box. Check it, then press Enter.

It finds the right tabs by itself. To choose them, turn off **Find the right tabs for me**. To check results in the panel first, turn off **Put results in my chat box** in Settings.

## Ask from the chat

In Claude, ChatGPT, Gemini or Microsoft Copilot in Chrome, you don't need to open the panel. Open the site you want in a tab, then type a normal request in the chat and press Enter:

```
best 16 GB laptop from Amazon
```

When a message names a site you have open, or mentions your open tabs, the extension finds the tab, collects the information and puts it in the message box. Small spelling mistakes in the site name are fine. Check the text, then press Enter to send it.

- To have it sent without checking, press **Always send for me** on the card. You can turn this off in Settings.
- If it noticed a message by mistake, press **Send without tabs**. To stop it noticing messages, turn off **Notice requests by itself** in Settings.
- To ask about all your open tabs, or to be explicit, start the message with `tabs:`. You can also press **From my tabs**.

Requests from the chat read and search only. They never click buttons or fill in forms on other sites. Press **Allow access** in the panel once before the first request.

## Use it from the Claude app

With the add-on, Claude decides by itself when a request needs your open tabs, gets the information and answers in the same chat.

1. Double-click `tab-to-chat-connector.mcpb` from the unzipped folder and install it in the Claude desktop app. If nothing opens, use **Settings**, **Extensions**, **Advanced settings**, **Install Extension**.
2. Start a new chat and type "connect to Chrome". Claude copies a connection code.
3. In Chrome, open the Tab to Chat Connector panel, go to **Settings** and paste the code into **Connection code**.
4. Ask normally: "best 16 GB laptop from Amazon, use my open tabs".

It only reads and searches. The add-on is a local MCP server, so it won't work where MCP is blocked. Use Claude in Chrome there.

## Use it from VS Code

Copilot in VS Code can use your open Chrome tabs, without MCP or an API key. You need VS Code 1.95 or later.

1. In VS Code, open the Command Palette and run **Extensions: Install from VSIX**. Choose `tab-to-chat-connector-vscode.vsix` from the unzipped folder.
2. Run **Tab to Chat Connector: Connect to Chrome** from the Command Palette. This copies a connection code.
3. In Chrome, open the Tab to Chat Connector panel, go to **Settings** and paste the code into **Connection code**.
4. In Copilot Chat, choose **Agent** mode and ask: "Use my open tabs to find the best 16 GB laptop on Amazon".

Copilot can search the site, or read, click and type in a tab. VS Code asks before it uses your tabs, and before risky steps. See `vscode/README.md` for details and for using it with Claude Code.

## How far can it go?

| Choice | What it does | API key |
|---|---|---|
| Read my tabs only | Reads the ticked tabs | No |
| Search and follow links (default) | Also searches those sites and opens matching pages | No |
| Click and type with AI | Claude works through pages step by step | Yes |

### Search and follow links

This works like a small web crawler:

1. It types the main words of your task into the site's own search, when the site has a normal search form.
2. It scores every visible link by how well it matches your task and opens the best ones first, including "Next" pages.
3. It opens each page in a background tab, reads it and closes it. Pages built with JavaScript work too.
4. It uses the product, price and rating data that many sites publish for search engines.

It is careful on purpose. It opens one page at a time per site with a pause in between, and follows each site's `robots.txt`. It stops if a site refuses or asks for a human check. It never opens links that look like they log out, buy, delete or add to a cart, and never follows links from private sites.

The limit is 10 extra pages, which you can change in Settings. **Follow links to other sites** lets it start from search results.

Some sites don't allow automated reading in their terms. Checking that is up to you.

### Click and type with AI

Choose **Click and type with AI** and add an Anthropic API key in Settings. Then ask for something like "In the Amazon tab, search for 16 GB laptops and tell me the cheapest one".

Claude picks from the tabs you ticked, reads the ones that fit, and works one step at a time. The steps appear in the panel, and **Cancel** stops it. Keep the panel open while it works.

| Action | What happens |
|---|---|
| Reading, scrolling, going back, following links on the same site, "Next" and "Show more" | Runs without asking |
| Other buttons, typing, dropdowns | Asks. You can allow these for the rest of the run on that site |
| Buying, sending, submitting, deleting, signing in or out, downloading, or anything on a private site | Asks every time |
| Going to a site you did not tick | Asks first |
| Passwords, codes, ID and payment fields, file uploads | Never done |

These checks use the wording and type of each control, so they can miss an unusual one. Watch what it does, especially on accounts that matter.

Each step is a paid API request, and long tasks use many. Lower **Most steps** or **Characters per tab** in Settings to spend less.

## Two ways to get the answer

| | My chat tab (default) | Anthropic API |
|---|---|---|
| API key | Not needed | Needed, billed by Anthropic |
| How tabs are filtered | By words from your task, on your computer | Claude reads text from every ticked tab |
| What reaches the chat | Your task and the matching text | The finished answer and a list of tabs read |

Word matching is simple: it won't know that "notebook" means "laptop". If a tab is left out by mistake, add a word from that page to your task.

## Privacy

The full policy is in [PRIVACY.md](PRIVACY.md).

- It reads tabs only when you press Run. With **Find the right tabs for me** on, it reads the tab you name, or all open tabs that aren't private if you name none. Only matching text goes to the chat.
- With **Find the right tabs for me** off, it reads only the ticked tabs. It can also open pages from those sites, depending on how far you let it go.
- Search and follow links sends the main words of your task to the search box of each ticked site. The pages open with your normal sign-in, so sites can record the visit.
- When it clicks and types, the text of the pages it reads goes to Anthropic. It says whether a field is filled, but not what is in it.
- Email, banking, health and password sites it recognises start unticked. This is a guess based on the address, so check the list yourself.
- It never reads what is typed in form fields, including passwords.
- There is no analytics and no server of our own. In API mode, page text goes to Anthropic. In chat mode, text goes only to the chat you choose.
- If you connect VS Code or the Claude app, text from the pages they read goes to the chat you use there. The connection stays on your computer and needs a code.
- An API key is saved unencrypted in your Chrome profile. Don't add one on a shared computer.
- Web pages can contain text that tries to trick an AI. The prompt tells the AI to ignore it, but check important answers against the source.

### Permissions

| Permission | Why |
|---|---|
| `tabs` | List open tabs with their titles and addresses |
| `scripting` | Read ticked pages, click and type in them, and fill the chat box |
| `sidePanel` | Show the panel |
| `storage` | Save your settings |
| `alarms` | Check whether VS Code or the Claude app is open, if you connected one |
| Access to 127.0.0.1 | Talk to VS Code or the Claude app on this computer |
| Access to Claude, ChatGPT, Gemini and Copilot | Notice requests in the message box and fill in the result. Other messages stay on the page |
| Site access (optional) | Read the pages you ask about. Requested once at the start, or per site if you prefer |

## Limits

- It can't read PDFs, Chrome's own pages, the Chrome Web Store, sleeping tabs, embedded frames, or apps that draw text as images, such as Google Docs.
- Pages that load as you scroll are read only as far as they have loaded.
- Search and follow links can't press buttons, so it can't use search boxes that need one, filters or "Load more".
- Some controls ignore clicks from extensions. Drag and drop, hover menus and pop-up dialogs are not supported.
- Chat sites change their design. If Send to chat stops working, use Copy. The message box code is in `lib/insert.js`.

## Development

There is no build step and nothing to install. Edit the files, then reload the extension.

```
npm test
```

After changing the `vscode` folder, build its package again:

```
cd vscode
npx @vscode/vsce package --allow-missing-repository -o tab-to-chat-connector-vscode.vsix
```

Before sharing a new version, raise the version in `manifest.json`, `package.json`, `vscode/package.json`, `claude-app/manifest.json` and `claude-app/index.cjs`, build the VS Code package, and then make the download files:

```
npm run build
```

`release/chrome-web-store.zip` is the version to upload to the Chrome Web Store. The text and pictures for the listing are in `store/`.

| File | Purpose |
|---|---|
| `sidepanel.*` | The panel and the main flow |
| `chat.js` | Notices requests in AI chats, and shows the button and card |
| `background.js` | Opens the panel and handles requests from the chat |
| `lib/run.js` | Reads tabs and builds the result |
| `lib/settings.js` | Default settings |
| `lib/pick.js` | Finds the tab a request is about |
| `lib/bridge.js` | Does the work that VS Code asks for |
| `vscode/` | The VS Code extension, and the local server it shares with the Claude app |
| `claude-app/` | The add-on for the Claude app |
| `lib/sites.js` | Private sites, chat sites, unreadable pages |
| `lib/extract.js` | Reads text from a page |
| `lib/rank.js` | Picks matching passages |
| `lib/prompt.js` | Builds the text for the chat |
| `lib/anthropic.js` | API mode |
| `lib/crawl.js` | Searches sites and follows links without AI |
| `lib/page-links.js` | Finds links and the search box on a page |
| `lib/robots.js` | Reads and applies `robots.txt` |
| `lib/agent.js` | Runs the steps when it clicks and types |
| `lib/page-agent.js` | Finds, clicks and fills controls on a page |
| `lib/risk.js` | Decides which actions need your approval |
| `lib/insert.js` | Fills the chat box |

### Check before a release

- [ ] Run on several normal tabs, one PDF and one `chrome://` page
- [ ] Refuse Chrome's site prompt and check that the tab is reported as skipped
- [ ] Send to Claude, ChatGPT and Gemini, and check that nothing is sent automatically
- [ ] Search and follow links on a shop, a news site and a job site
- [ ] Let it click: check that a "Buy" or "Send" button asks first, and that Skip and Cancel work
- [ ] Open a bank or email site and check that it starts unticked

## Licence

MIT. See `LICENSE`.
