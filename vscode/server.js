// A small server on this computer only. Chrome asks it for work, and VS Code
// (or the tabs command) hands it requests. Every call needs the connection code.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 43117;
const HOLD = 20000;          // how long Chrome's question for work stays open
const CHROME_WAIT = 40000;   // Chrome checks for VS Code every 30 seconds
const JOB_LIMIT = 5 * 60000;
const MAX_BODY = 4 * 1024 * 1024;

// The code is stored where only this user can read it.
function readToken(dir = path.join(os.homedir(), '.tab-to-chat-connector')) {
  const file = path.join(dir, 'code');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(file, crypto.randomBytes(24).toString('base64url'), { flag: 'wx', mode: 0o600 });
  } catch (e) { if (e.code !== 'EEXIST') throw e; }
  return fs.readFileSync(file, 'utf8').trim();
}

const same = (a, b) => {
  const hash = (s) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
};

function createServer(token, { chromeWait = CHROME_WAIT, hold = HOLD } = {}) {
  const queue = [];            // messages for Chrome
  const jobs = new Map();      // id -> response stream of whoever asked
  let waiting = null;          // Chrome's open question for work
  let lastSeen = 0;
  const connected = () => !!waiting || Date.now() - lastSeen < 8000;

  function flush() {
    if (!waiting || !queue.length) return;
    const res = waiting;
    waiting = null;
    lastSeen = Date.now();
    json(res, 200, queue.splice(0));
  }
  const toChrome = (m) => { queue.push(m); flush(); };

  function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  async function readBody(req) {
    let size = 0;
    const parts = [];
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) throw new Error('too large');
      parts.push(c);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  }

  function ask(req, res, body) {
    const id = crypto.randomUUID();
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    const write = (m) => res.write(`${JSON.stringify(m)}\n`);
    let sent = false;
    let over = false;
    const finish = (m) => { if (over) return; over = true; clean(); if (m) write(m); res.end(); };
    const start = () => { sent = true; clearTimeout(noChrome); clearInterval(check); toChrome({ type: 'run', id, tool: String(body.tool), input: body.input ?? {} }); };
    const noChrome = setTimeout(() => finish({ type: 'error', text: 'Chrome is not connected. Ask the user to open Chrome, and to check the VS Code connection in the Settings of the Tab to Chat Connector panel.' }), chromeWait);
    const check = setInterval(() => { if (connected()) start(); }, 250);
    const limit = setTimeout(() => { toChrome({ type: 'cancel', id }); finish({ type: 'error', text: 'Chrome took too long. Try a smaller request.' }); }, JOB_LIMIT);
    function clean() { clearTimeout(noChrome); clearInterval(check); clearTimeout(limit); jobs.delete(id); }
    jobs.set(id, { write, finish });
    write({ type: 'started', id });
    if (connected()) start(); else write({ type: 'progress', text: 'Waiting for Chrome...' });
    // The user pressed stop, or closed the window.
    res.on('close', () => { if (over) return; over = true; clean(); if (sent) toChrome({ type: 'cancel', id }); });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const { port } = server.address();
      // Web pages must never reach this, whatever address they use for it.
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return json(res, 403, {});
      if (/^(https?|null)/i.test(req.headers.origin ?? '')) return json(res, 403, {});
      if (!same(req.headers.authorization ?? '', `Bearer ${token}`)) return json(res, 401, {});

      const route = `${req.method} ${req.url}`;
      if (route === 'GET /status') return json(res, 200, { app: 'tab-to-chat-connector', connected: connected() });
      if (route === 'GET /next') {
        if (waiting) json(waiting, 200, []);
        waiting = res;
        lastSeen = Date.now();
        const timer = setTimeout(() => { if (waiting === res) { waiting = null; lastSeen = Date.now(); json(res, 200, []); } }, hold);
        res.on('close', () => { clearTimeout(timer); if (waiting === res) waiting = null; });
        return flush();
      }
      if (req.method !== 'POST') return json(res, 404, {});
      const body = await readBody(req);
      if (route === 'POST /ask') return ask(req, res, body);
      if (route === 'POST /answer') { toChrome({ type: 'answer', id: body.id, value: body.value }); return json(res, 200, {}); }
      if (route === 'POST /reply') {
        lastSeen = Date.now();
        const job = jobs.get(body.id);
        const { id, ...m } = body;
        if (m.type === 'result' || m.type === 'error') job?.finish(m); else job?.write(m);
        return json(res, 200, {});
      }
      return json(res, 404, {});
    } catch { if (!res.headersSent) json(res, 400, {}); else res.end(); }
  });
  server.requestTimeout = 0;
  return server;
}

module.exports = { createServer, readToken, PORT };
