import test from 'node:test';
import assert from 'node:assert/strict';
import { bestSeeds, fixNames, pickTabs, siteNames } from '../lib/pick.js';
import { keywords, searchWords } from '../lib/rank.js';
import { normalize } from '../lib/crawl.js';

const tabs = ['https://www.amazon.in/', 'https://en.wikipedia.org/wiki/Tea', 'https://mail.google.com/', 'https://claude.ai/new', 'chrome://newtab/']
  .map((url, id) => ({ id, url, title: '' }));
const ids = (task) => pickTabs(task, tabs).tabs.map((t) => t.id);

test('finds the tab a casual request is about', () => {
  assert.deepEqual(ids('can u check the best 16gb laptop avilable on amazon the amazon tab is open'), [0]);
  assert.deepEqual(ids('amazon 16gb laptops'), [0]);
  assert.deepEqual(ids('best laptop'), [0, 1]);
});

test('never picks a private tab by itself', () => {
  const r = pickTabs('check the google tab', tabs);
  assert.deepEqual(r.tabs, []);
  assert.equal(r.privateTab.id, 2);
});

test('casual wording becomes a clean search', () => {
  assert.equal(searchWords('can u check the best 16gb laptop avilable on amazon the amazon tab is open', 'www.amazon.in'), '16 gb laptop');
  assert.deepEqual(keywords('16GB laptops'), ['16', 'gb', 'laptop']);
});

test('searches from the tabs that fit best', () => {
  const pages = [{ title: 'Laptops', text: '16 GB laptop deals' }, { title: 'Tea', text: 'green tea' }];
  assert.deepEqual(bestSeeds('16gb laptop', pages), [pages[0]]);
});

test('tracking in the path is removed', () => {
  assert.equal(normalize('https://a.com/dp/B01/ref=sr_1_4?x=1'), 'https://a.com/dp/B01?x=1');
});

test('understands misspelled site names, but not other words', () => {
  assert.equal(fixNames('can get the best 16 gb laptop from amazom', tabs), 'can get the best 16 gb laptop from amazon');
  for (const w of ['amzon', 'amazoon', 'amaozn']) assert.equal(fixNames(w, tabs), 'amazon', w);
  assert.equal(fixNames('amazing motion', tabs), 'amazing motion');
  assert.deepEqual(siteNames(tabs), ['amazon', 'wikipedia']);
});
