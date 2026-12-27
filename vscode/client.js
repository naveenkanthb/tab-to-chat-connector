// Sends one request to the server and follows its progress.
const http = require('node:http');
const { PORT } = require('./server.js');

function send(token, method, path, body, { port = PORT, timeout = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const data = body && JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, method, path, timeout,
      headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${token}`, ...(data && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }) },
    }, (res) => resolve({ res, req }));
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(data);
  });
}

async function status(token, options) {
  const { res } = await send(token, 'GET', '/status', null, { timeout: 3000, ...options });
  let text = '';
  for await (const c of res) text += c;
  return res.statusCode === 200 ? JSON.parse(text) : null;
}

// confirm(card) resolves to 'yes', 'rest' or 'no'. Resolves to the result text.
async function ask(token, tool, input, { onProgress = () => {}, confirm = async () => 'no', onCancel = () => {}, port } = {}) {
  const { res, req } = await send(token, 'POST', '/ask', { tool, input }, { port });
  if (res.statusCode !== 200) { res.resume(); throw new Error('The connection to Chrome was refused.'); }
  let cancelled = false;
  onCancel(() => { cancelled = true; req.destroy(); });
  let id;
  let buffer = '';
  res.setEncoding('utf8');
  try {
    for await (const chunk of res) {
      buffer += chunk;
      for (let end; (end = buffer.indexOf('\n')) >= 0;) {
        const m = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (m.type === 'started') id = m.id;
        else if (m.type === 'progress') onProgress(m.text);
        else if (m.type === 'confirm') confirm(m).catch(() => 'no').then((value) => send(token, 'POST', '/answer', { id, value }, { port })).then(({ res: r }) => r.resume(), () => {});
        else if (m.type === 'result') return m.text;
        else if (m.type === 'error') throw new Error(m.text);
      }
    }
  } catch (e) {
    if (cancelled) throw new Error('Stopped.');
    throw e;
  }
  throw new Error(cancelled ? 'Stopped.' : 'The connection to Chrome was lost. Try again.');
}

module.exports = { ask, status };
