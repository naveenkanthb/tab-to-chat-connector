import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import serverModule from '../vscode/server.js';
import clientModule from '../vscode/client.js';

const { createServer, readToken } = serverModule;
const { ask, status } = clientModule;

async function start(t, options) {
  const server = createServer('secret', { hold: 300, chromeWait: 500, ...options });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { port } = server.address();
  const http = (p, { headers = {}, ...o } = {}) => fetch(`http://127.0.0.1:${port}${p}`, { ...o, headers: { authorization: 'Bearer secret', ...headers } });
  const reply = (body) => http('/reply', { method: 'POST', body: JSON.stringify(body) });
  const next = async () => { for (;;) { const m = await (await http('/next')).json(); if (m.length) return m; } };
  return { port, http, reply, next };
}

test('refuses web pages and wrong codes', async (t) => {
  const s = await start(t);
  assert.equal((await s.http('/status', { headers: { authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await s.http('/status', { headers: { origin: 'https://evil.com' } })).status, 403);
  assert.equal((await s.http('/status', { headers: { origin: 'chrome-extension://abc' } })).status, 200);
  assert.equal((await status('wrong', { port: s.port })), null);
});

test('passes a request, progress, a question and the result', async (t) => {
  const s = await start(t);
  const seen = [];
  const answer = ask('secret', 'use_open_tab', { tab: 1 }, { port: s.port, onProgress: (x) => seen.push(x), confirm: async (c) => { seen.push(c.title); return 'yes'; } });
  const [job] = await s.next();
  assert.deepEqual([job.type, job.tool, job.input], ['run', 'use_open_tab', { tab: 1 }]);
  await s.reply({ id: job.id, type: 'progress', text: 'Reading' });
  await s.reply({ id: job.id, type: 'confirm', title: 'Click?' });
  const [reply] = await s.next();
  assert.deepEqual([reply.type, reply.value], ['answer', 'yes']);
  await s.reply({ id: job.id, type: 'result', text: 'ünïcode ₹' });
  assert.equal(await answer, 'ünïcode ₹');
  assert.deepEqual(seen.filter((x) => x !== 'Waiting for Chrome...'), ['Reading', 'Click?']);
});

test('stopping tells Chrome, and a missing Chrome gives a clear error', async (t) => {
  const s = await start(t);
  await assert.rejects(ask('secret', 'x', {}, { port: s.port }), /Chrome is not connected/);
  let stop;
  const poll = s.next();
  const p = ask('secret', 'x', {}, { port: s.port, onCancel: (f) => { stop = f; } });
  const [job] = await poll;
  while (!stop) await new Promise((r) => setTimeout(r, 10));
  stop();
  await assert.rejects(p, /Stopped/);
  assert.deepEqual(await s.next(), [{ type: 'cancel', id: job.id }]);
});

test('the code is created once and only this user can read it', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tta-')), 'x');
  assert.equal(readToken(dir), readToken(dir));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'code')).mode & 0o777, 0o600);
});
