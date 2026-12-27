import { RULES, sourceBlocks, newMark } from './prompt.js';

const FRIENDLY = {
  401: 'The API key was rejected. Check it in Settings.',
  403: 'This API key is not allowed to do that.',
  404: 'That model was not found. Check the model name in Settings.',
  413: 'The request is too large. Lower the limits in Settings.',
  429: 'Rate limit reached. Wait a minute and try again.',
  529: 'The Anthropic API is busy. Try again shortly.',
};

const pause = (ms, signal) => new Promise((ok, no) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('Stopped', 'AbortError')); }, { once: true });
});

export async function callClaude({ key, workspace, signal, body }) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
          'anthropic-version': '2026-10-21',
          'anthropic-dangerous-direct-browser-access': 'true',
          // Only needed for keys that cover a whole organization.
          ...(workspace && { 'anthropic-workspace-id': workspace }),
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error('Could not reach the Anthropic API. Check your connection.');
    }
    if ((res.status === 429 || res.status === 529) && attempt < 2) {
      const seconds = Number(res.headers.get('retry-after')) || 3 * (attempt + 1);
      await pause(Math.min(seconds, 30) * 1000, signal);
      continue;
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = data?.error?.message;
      throw new Error(FRIENDLY[res.status] ?? `Anthropic API error ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    if (data?.stop_reason === 'refusal') throw new Error('The model declined this task.');
    return data;
  }
}

export const textOf = (data) => (data?.content ?? [])
  .filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();

export async function askClaude({ key, workspace, model, task, pages, signal }) {
  const data = await callClaude({
    key, workspace, signal,
    body: {
      model,
      max_tokens: 8000,
      system: RULES.join('\n'),
      messages: [{ role: 'user', content: `${sourceBlocks(pages, newMark())}\n\nTask: ${task}` }],
    },
  });
  const text = textOf(data);
  if (!text) throw new Error('The API returned an empty answer.');
  return { text, cut: data.stop_reason === 'max_tokens' };
}
