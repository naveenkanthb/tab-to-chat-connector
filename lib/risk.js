// Decides how much say the user gets over each action. This is ordinary code,
// not the AI's opinion, so a web page can't talk its way past it.
//   auto   - runs without asking
//   ask    - asks, and can be allowed for the rest of the run on that site
//   always - asks every single time
//   block  - never done
import { isPrivate, parseUrl } from './sites.js';

const RISKY = new RegExp([
  '\\b(buy|order|checkout|check out|pay|payment|purchase|subscribe|unsubscribe|donate|transfer|withdraw|deposit|bid',
  'send|post|publish|share|reply|comment|submit|apply|register|sign ?up|sign ?in|log ?in|log ?out|sign ?out|enrol+',
  'delete|remove|clear|reset|discard|cancel|deactivate|close account|block|report',
  'confirm|accept|agree|approve|authori[sz]e|allow|grant|install|upload|download|save|update',
  'book|reserve|place|proceed|continue|call|invite|follow|like|vote|rate)\\b',
].join('|'), 'i');
const RISKY_HINDI = /खरीद|भुगतान|ऑर्डर|भेज|हटा|मिटा|रद्द|पुष्टि|स्वीकार|सबमिट|जमा/;
const RISKY_PATH = /(log|sign)-?_?(out|off)|delete|remove|unsubscribe|checkout|cancel|confirm|add-?_?to-?_?cart|buy/i;
const HARMLESS = /^(next|previous|prev|show (more|less|all)|load more|see (more|all)|view (more|all)|read more|more|details|expand|collapse)( page| results| reviews)?[ .…›»]*$/i;
const SECRET = /passw|passcode|passphrase|\bpin\b|\botp\b|one.?time|\bcvv\b|\bcvc\b|card.?(number|no\b)|security.?code|aadha+r|\bpan\b|\bssn\b|social security|passport|account.?(number|no\b)|\bifsc\b|\bupi\b|api.?key|secret|seed phrase/i;

const no = (why) => ({ level: 'block', why });
const always = (why) => ({ level: 'always', why });

export function isSecretField(t) {
  return t.type === 'password' || /^(cc-|current-password|new-password|one-time-code)/.test(t.autocomplete ?? '') ||
    SECRET.test(`${t.name ?? ''} ${t.label ?? ''}`.replace(/[_-]/g, ' '));
}

// Opening some links does something, such as logging out or adding to a cart.
export function isActionLink(text, url) {
  const u = parseUrl(url);
  if (!u || RISKY_PATH.test(u.pathname) || /(^|[?&])(action|do|cmd)=/i.test(u.search) || RISKY_PATH.test(u.search)) return true;
  return text.split(/\s+/).length <= 3 && (RISKY.test(text) || RISKY_HINDI.test(text));
}

// t: what the page reports about the target. action: click | type | select
export function rate(action, t, { enter = false } = {}) {
  if (t.type === 'file') return no('It never chooses files to upload.');
  if (action !== 'click' && isSecretField(t)) return no('It never fills in passwords, codes, ID or payment details. The user must do that.');

  const link = t.href ? parseUrl(t.href) : null;
  const page = parseUrl(t.pageUrl);
  if (action === 'click' && link && !['http:', 'https:', 'javascript:'].includes(link.protocol)) {
    return no('This link opens another app.');
  }
  if (isPrivate(t.pageUrl)) return always('This site is marked private.');
  if (action === 'click') {
    if (!t.label) return always('This control has no name, so check it on the page.');
    if (RISKY.test(t.label) || RISKY_HINDI.test(t.label)) return always('This may change, send or buy something.');
    if (t.download) return always('This downloads a file.');
    if (t.submits && !t.search) return always('This submits a form.');
    if (link && link.protocol !== 'javascript:') {
      if (link.origin !== page?.origin) return { level: 'ask', why: `This goes to ${link.hostname}.`, goesTo: link.href };
      if (RISKY_PATH.test(link.pathname + link.search)) return always('This may change, send or buy something.');
      if (link.href.split('#')[0] !== page.href.split('#')[0]) return { level: 'auto' };
    }
    if (t.reveals || HARMLESS.test(t.label)) return { level: 'auto' };
    return { level: 'ask', why: '' };
  }
  if (enter && !t.search) return always('Pressing Enter here may send or submit it.');
  return { level: 'ask', why: '' };
}
