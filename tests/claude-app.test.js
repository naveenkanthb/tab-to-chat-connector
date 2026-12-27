import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';

test('the Claude app add-on starts, lists its tools and rejects unknown calls', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tta-'));
  const p = spawn(process.execPath, ['claude-app/index.cjs'], { env: { ...process.env, HOME: home, USERPROFILE: home } });
  t.after(() => p.kill());
  const lines = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  const call = async (m) => { p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); return JSON.parse((await lines.next()).value); };
  const hello = await call({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } });
  assert.equal(hello.result.protocolVersion, '2025-06-18');
  assert.equal(hello.result.serverInfo.version, JSON.parse(fs.readFileSync('claude-app/manifest.json')).version);
  p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\nnot json\n');
  const { result } = await call({ id: 2, method: 'tools/list' });
  assert.deepEqual(result.tools.map((x) => x.name), JSON.parse(fs.readFileSync('claude-app/manifest.json')).tools.map((x) => x.name));
  assert.equal((await call({ id: 3, method: 'tools/call', params: { name: 'use_open_tab' } })).error.code, -32602);
  assert.equal((await call({ id: 4, method: 'nope' })).error.code, -32601);
});
