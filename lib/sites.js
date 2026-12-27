// Decides which tabs can be read, which are private, and which are AI chats.

const CHAT_HOSTS = [
  ['claude.ai', 'Claude'],
  ['chatgpt.com', 'ChatGPT'],
  ['chat.openai.com', 'ChatGPT'],
  ['gemini.google.com', 'Gemini'],
  ['copilot.microsoft.com', 'Copilot'],
  ['m365.cloud.microsoft', 'Copilot'],
];

// Unticked by default. This is a best guess from the address, not a guarantee.
const PRIVATE_HOSTS = [
  // Email
  'mail.google.com', 'outlook.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com',
  'outlook.cloud.microsoft', 'mail.yahoo.com', 'mail.proton.me', 'mail.zoho.com', 'mail.zoho.in',
  'mail.rediff.com', 'icloud.com', 'fastmail.com',
  // Private messages
  'web.whatsapp.com', 'web.telegram.org', 'messages.google.com', 'messenger.com',
  // Password managers and account pages
  'passwords.google.com', 'accounts.google.com', 'myaccount.google.com', '1password.com',
  '1password.eu', 'bitwarden.com', 'lastpass.com', 'dashlane.com', 'keepersecurity.com', 'nordpass.com',
  // Banking, payments and investing
  'paypal.com', 'paytm.com', 'phonepe.com', 'pay.google.com', 'razorpay.com', 'stripe.com', 'wise.com',
  'revolut.com', 'onlinesbi.sbi', 'sbi.co.in', 'sbicard.com', 'kotak.com', 'chase.com', 'wellsfargo.com',
  'citi.com', 'americanexpress.com', 'capitalone.com', 'hsbc.com', 'hsbc.co.in', 'barclays.co.uk',
  'zerodha.com', 'groww.in', 'upstox.com', 'fidelity.com', 'schwab.com', 'vanguard.com', 'coinbase.com',
  'binance.com', 'incometax.gov.in',
  // Health
  'mychart.com', 'mychart.org', 'practo.com', '1mg.com', 'apollo247.com', 'abdm.gov.in', 'patient.info',
];
const PRIVATE_WORDS = /bank|webmail|mychart|patient|health|clinic|hospital|medical|pharmacy|insurance/i;

const matches = (host, domain) => host === domain || host.endsWith('.' + domain);

export function parseUrl(url) {
  try { return new URL(url); } catch { return null; }
}

export function chatName(url) {
  const u = parseUrl(url);
  return CHAT_HOSTS.find(([d]) => u && matches(u.hostname, d))?.[1] ?? null;
}

export function isPrivate(url) {
  const u = parseUrl(url);
  if (!u) return false;
  return PRIVATE_HOSTS.some((d) => matches(u.hostname, d)) || PRIVATE_WORDS.test(u.hostname);
}

// Returns a plain-language reason, or null when the page can be read.
export function blockedReason(url) {
  const u = parseUrl(url);
  if (!u) return 'No page loaded';
  if (u.protocol === 'file:') return 'Local file';
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'Browser page';
  if (u.hostname === 'chromewebstore.google.com' ||
      (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore'))) return 'Chrome Web Store';
  if (/\.pdf$/i.test(u.pathname)) return 'PDF';
  return null;
}

export function originPattern(url) {
  const u = parseUrl(url);
  return u ? `${u.protocol}//${u.hostname}/*` : null;
}

const SECRET_PARAM = /token|secret|passw|pwd|auth|session|^sid$|signature|^sig$|api.?key|^key$|^code$|otp|email|^x-amz|^x-goog/i;

// Addresses can carry login tokens, so remove those before sharing them.
export function cleanUrl(url) {
  const u = parseUrl(url);
  if (!u) return '';
  u.username = ''; u.password = ''; u.hash = '';
  for (const k of [...new Set(u.searchParams.keys())]) if (SECRET_PARAM.test(k)) u.searchParams.delete(k);
  return u.href.length > 300 ? u.origin + u.pathname.slice(0, 250) : u.href;
}

const GENERIC = new Set(['www', 'com', 'co', 'org', 'net', 'gov', 'ac', 'edu']);

// www.amazon.in -> amazon, en.wikipedia.org -> wikipedia
export function siteName(url) {
  const parts = (parseUrl(url)?.hostname ?? '').split('.').slice(0, -1).filter((p) => !GENERIC.has(p));
  return parts.at(-1)?.replace(/[^a-z0-9]/gi, '').toLowerCase() ?? '';
}

// "In the Amazon tab, ..." means only that tab. Returns the tabs the task names.
export function namedTabs(task, tabs) {
  return tabs.filter((t) => {
    const name = siteName(t.url);
    if (!name || name.length < 3) return false;
    const before = `\\b(in|on|from|at|and|or|use|using|open|check|compare|search)\\s+(the\\s+|my\\s+)?${name}\\b`;
    return new RegExp(`${before}|\\b${name}(\\.\\w+)*\\s+(tab|page|site|website)\\b`, 'i').test(task);
  });
}
