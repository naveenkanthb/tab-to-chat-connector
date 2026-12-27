# Chrome Web Store: what to paste

Upload `release/chrome-web-store.zip`. Then fill in each tab as below.

## Store listing

**Title and summary** come from the package.

**Description**

```
Ask a question, and Tab to Chat Connector finds the answer in the tabs you already have open.

Type a request such as "best 16 GB laptop on Amazon". The extension finds that tab, uses the site's own search, opens the best matching pages in the background and collects the relevant text. It then puts the text in the message box of your AI chat, ready for you to send.

HOW TO USE IT
- From the side panel: click the icon, type your request and press Run.
- From your chat: in Claude, ChatGPT, Gemini or Microsoft Copilot, type a request that names a site you have open, such as "best laptop from Amazon", and press Enter.
- From VS Code or the Claude app: connect the companion add-on and ask there.

WHAT YOU CONTROL
- Nothing is read until you ask.
- You see the text before it is sent, unless you choose to have it sent for you.
- Bank, email and health sites it recognises are left out unless you choose them.
- It never reads or fills in passwords.
- It follows each site's robots.txt and stops when a site refuses.

No account, analytics or ads. An Anthropic API key is optional, for having Claude click and type through a page while you approve important steps. Anthropic charges for API use.

Limits: it can't read PDFs, Google Docs or pages that block automated reading.

Tab to Chat Connector is an independent project. It is not made or endorsed by Anthropic, OpenAI, Google, Microsoft or Amazon.
```

**Category:** Workflow & Planning (or Tools)
**Language:** English
**Store icon:** `icons/icon128.png`
**Screenshots:** `store/screenshot-1.png`, `screenshot-2.png`, `screenshot-3.png`
**Small promo tile:** `store/promo-small.png`
**Support URL:** `https://github.com/naveenkanthb/tab-to-chat-connector/issues`

## Privacy practices

**Single purpose**

```
Finds information in the user's open tabs in response to a request they type, and places it in the AI chat they choose.
```

**Permission justifications**

| Permission | Paste this |
|---|---|
| tabs | Lists open tabs by title and address, so the extension can find the tab the user's request is about and show the list for them to choose from. |
| scripting | Reads the text of the tabs that fit the request, and places the result in the chat message box. Runs only after the user starts a request. All injected code is in the package. |
| sidePanel | Shows the extension's interface, where the user types requests and checks results. |
| storage | Saves the user's settings on their own computer. |
| alarms | If the user has connected VS Code or the Claude app, checks twice a minute whether it is running. Not used otherwise. |
| Host permissions | Users can ask about any website they have open, so the sites can't be listed in advance. Access to all sites is optional and requested in the panel, and users can choose to be asked for each site instead. Claude, ChatGPT, Gemini and Microsoft Copilot are needed to notice, when the user presses Enter, a request that names an open site or starts with "tabs:", and to insert the result. The message is only sent for the user if they turn that on. 127.0.0.1 is used only to talk to the companion add-on for VS Code or the Claude app on the same computer. |

**Remote code:** No, I am not using remote code.

**Data usage:** tick these

- Authentication information (the optional API key, stored locally and sent to Anthropic)
- Web history (titles and addresses of open tabs)
- Website content (text of pages the user asks about)

Then read the three certification statements. They match how the extension works: data is not sold, not used for unrelated purposes, and not used for credit decisions.

**Privacy policy URL:** the public address of `PRIVACY.md`:
`https://github.com/naveenkanthb/tab-to-chat-connector/blob/main/PRIVACY.md`

## Distribution

- **Payments:** free
- **Visibility:** Unlisted for the first release, so only people with the link can install it. Change it to Public later.
- **Regions:** all

## Test instructions for the reviewer

```
No account or API key is needed.
1. Open https://en.wikipedia.org/wiki/Laptop in a tab.
2. Click the extension icon, press "Allow access" and accept Chrome's prompt.
3. Leave the default settings. Type: laptop battery life on Wikipedia
4. Press Run. The steps appear, then the collected text appears under Result.
Without a chat tab open, use Copy. With Claude, ChatGPT or Gemini open, the text is placed in the message box and is not sent.
The VS Code connection and API key are optional and can be skipped.
```
