import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesRule, parseRobots } from '../lib/robots.js';
import { isTrap, normalize, sameSite, scoreLink } from '../lib/crawl.js';
import { isActionLink } from '../lib/risk.js';
import { keywords, searchWords } from '../lib/rank.js';
import { namedTabs } from '../lib/sites.js';

test('robots.txt: longest rule wins, Allow wins a tie, wildcards work', () => {
  const r = parseRobots('Disallow: /ignored\nUser-agent: other\nDisallow: /\n\nUser-agent: *\nDisallow: /shop\nAllow: /shop/open\nDisallow: /*.php$\nDisallow: /tie\nAllow: /tie\nCrawl-delay: 4');
  const ok = (p) => r.allows(`https://a.com${p}`);
  assert.deepEqual(['/ignored', '/shop/x', '/shop/open/1', '/a/b.php', '/a/b.php?x=1', '/tie', '/'].map(ok), [true, false, true, false, true, true, true]);
  assert.equal(r.delay, 4);
});

test('robots.txt: a group for this extension replaces the general one', () => {
  const r = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: TabToChatConnector\nDisallow: /private\n');
  assert.ok(r.allows('https://a.com/x'));
  assert.ok(!r.allows('https://a.com/private'));
  assert.ok(matchesRule('/a*b*c$', '/aXbYcZc'));
  assert.ok(!matchesRule('/a$', '/ab'));
});

test('one address per page', () => {
  assert.equal(normalize('https://a.com/x?b=2&utm_source=z&a=1#top'), 'https://a.com/x?a=1&b=2');
  assert.equal(normalize('https://www.google.com/url?q=https%3A%2F%2Fb.com%2Fp&sa=U'), 'https://b.com/p');
  assert.equal(normalize('javascript:alert(1)'), null);
  assert.ok(sameSite('m.a.com', 'www.a.com') && !sameSite('nota.com', 'a.com'));
  assert.ok(isTrap('https://a.com/ab/ab/ab/') && isTrap('https://a.com/f.zip') && !isTrap('https://a.com/laptops/dell'));
});

test('links that match the task come first', () => {
  const terms = keywords('cheapest 16 GB laptop');
  const at = { depth: 0, parentMatched: true };
  const good = scoreLink({ text: 'Dell laptop 16 GB', href: 'https://a.com/1' }, terms, at);
  const next = scoreLink({ text: 'Next', href: 'https://a.com/p2', next: true }, terms, at);
  assert.ok(good > next && next > 0);
  assert.equal(scoreLink({ text: 'Careers', href: 'https://a.com/jobs' }, terms, at), 0);
});

test('links that do something are never opened', () => {
  for (const [t, u] of [['Log out', '/x'], ['', '/logout'], ['Add', '/cart?action=add'], ['Dell', '/add-to-cart/5']]) assert.ok(isActionLink(t, `https://a.com${u}`), t + u);
  assert.ok(!isActionLink('Dell Inspiron laptop 16 GB', 'https://a.com/p/1'));
});

test('site search words and named tabs', () => {
  assert.equal(searchWords('In the Amazon tab, find the cheapest 16 GB laptops', 'www.amazon.in'), '16 gb laptops');
  const tabs = [{ url: 'https://www.amazon.in/' }, { url: 'https://www.flipkart.com/' }, { url: 'https://en.wikipedia.org/' }];
  assert.deepEqual(namedTabs('In the Amazon tab, find laptops', tabs), [tabs[0]]);
  assert.deepEqual(namedTabs('compare Amazon and Flipkart prices', tabs), tabs.slice(0, 2));
  assert.deepEqual(namedTabs('find laptops', tabs), []);
});
