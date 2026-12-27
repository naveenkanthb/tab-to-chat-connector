# Privacy policy: Tab to Chat Connector

Last updated: 27 December 2026

Tab to Chat Connector is a Chrome extension that finds information in your open tabs when you ask, and passes it to an AI chat you choose. The developer runs no servers and never receives your data.

## What it reads, and when

It reads pages only after you start a request, by pressing Run, sending a chat message that names a site you have open or starts with `tabs:`, pressing From my tabs, or asking in VS Code or the Claude app after you connect it. It then uses:

- the titles and addresses of your open tabs, to find the right one
- the visible text and published product data of the tabs that fit your request, or of all open tabs not marked private if you name no site
- pages it opens from those sites while searching, if you allow it to follow links

On Claude, ChatGPT, Gemini and Microsoft Copilot, it checks the message box when you press Enter or Send, to notice requests that name a site you have open. This check happens on your computer. Other messages are not stored or sent anywhere by the extension. You can turn this off in Settings.

It does not read what is typed in form fields on other pages, including passwords. Bank, email and health sites it recognises are left out unless you select them yourself. This recognition is based on the address and can miss a site.

## Where the information goes

- **The AI chat you choose.** Matching text is placed in its message box. You decide whether to send it, unless you turn on Send it for me. The chat site's own privacy policy applies.
- **The sites you search.** The main words of your request are sent to the search page of the site you are using. Pages open with your normal sign-in, so sites can record the visit.
- **Anthropic, only if you add your own API key** and choose a mode that uses it. Your request and page text are sent to Anthropic's API.
- **VS Code or the Claude app, only if you connect them.** Page text goes to that app on the same computer, and from there to the chat you use in it.

The information is not sent anywhere else. There is no analytics, tracking or advertising.

## What is stored

Your settings are kept in your Chrome profile on your computer. If you add them, this includes your Anthropic API key and your connection code. They are not encrypted. Page text and requests are not saved by the extension after the request is done.

You can remove the key and code in Settings. Uninstalling the extension removes everything it stored in Chrome. If you used the VS Code extension or the Claude app add-on, also delete the `.tab-to-chat-connector` folder in your home folder.

## Limited use

The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements. Your data is used only to answer your request. It is not sold, not used for advertising or credit decisions, and not read by the developer.

## Changes and contact

Changes to this policy are published on this page. For questions, open an issue at https://github.com/naveenkanthb/tab-to-chat-connector/issues.
