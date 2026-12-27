import test from 'node:test';
import assert from 'node:assert/strict';
import { rate } from '../lib/risk.js';

const pageUrl = 'https://shop.com/list?page=1';
const level = (action, t, o) => rate(action, { pageUrl, label: '', ...t }, o).level;

test('ordinary browsing runs without asking', () => {
  assert.equal(level('click', { label: 'Dell Inspiron', href: 'https://shop.com/dell' }), 'auto');
  assert.equal(level('click', { label: 'Next page' }), 'auto');
  assert.equal(level('click', { label: 'Specifications', reveals: true }), 'auto');
});

test('anything that buys, sends or changes something always asks', () => {
  for (const label of ['Buy now', 'Place order', 'Send', 'Delete', 'Log out', 'Next (Pay now)', 'अभी खरीदें']) assert.equal(level('click', { label }), 'always', label);
  assert.equal(level('click', { label: 'Go', href: 'https://shop.com/account/delete' }), 'always');
  assert.equal(level('click', { label: 'Go', submits: true }), 'always');
  assert.equal(level('click', { label: '' }), 'always');
  assert.equal(level('type', { label: 'Message' }, { enter: true }), 'always');
});

test('unknown buttons, typing and other sites ask', () => {
  assert.equal(level('click', { label: 'Blue' }), 'ask');
  assert.equal(level('type', { label: 'Search', search: true }, { enter: true }), 'ask');
  assert.equal(level('click', { label: 'Review', href: 'https://other.com/' }), 'ask');
});

test('private sites always ask', () => {
  assert.equal(level('click', { label: 'Inbox', href: 'https://mail.google.com/a', pageUrl: 'https://mail.google.com/' }), 'always');
});

test('secrets, uploads and app links are never touched', () => {
  assert.equal(level('type', { type: 'password' }), 'block');
  assert.equal(level('type', { label: 'Card number' }), 'block');
  assert.equal(level('type', { name: 'user_otp' }), 'block');
  assert.equal(level('type', { autocomplete: 'cc-csc' }), 'block');
  assert.equal(level('click', { type: 'file', label: 'Photo' }), 'block');
  assert.equal(level('click', { label: 'Mail us', href: 'mailto:a@b.com' }), 'block');
  assert.equal(level('type', { label: 'Company' }), 'ask');
});
