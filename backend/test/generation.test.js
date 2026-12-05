import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAI } from '../src/services/ai.service.js';

function streamed(body, content, finish = 'stop') {
  const events = [
    { choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: finish }] },
  ].map(event => ({ id: 'test', object: 'chat.completion.chunk', created: 1, model: body.model, ...event }));
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
}

test('GPT-OSS uses low reasoning effort and retries an empty writer once with a larger budget', async () => {
  const originalFetch = globalThis.fetch, calls = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    if (!body.stream) return Response.json({ id: 'brief', object: 'chat.completion', created: 1, model: body.model, choices: [{ index: 0, message: { role: 'assistant', content: 'A short evidence brief.' }, finish_reason: 'stop' }] });
    return streamed(body, calls.length === 2 ? '' : 'The task owner is Mira [1].', calls.length === 2 ? 'length' : 'stop');
  };
  try {
    const ai = await createAI({ profile: 'cloud', chatModel: 'openai/gpt-oss-20b', groqApiKey: 'test', ollamaTimeout: 1000 });
    await ai.analyze({ question: 'Owner?', mode: 'qa', sources: [], analysis: {} });
    let answer = ''; for await (const part of ai.stream([['human', 'Owner?']])) answer += part;
    assert.equal(answer, 'The task owner is Mira [1].');
    assert.equal(calls.length, 3);
    assert.ok(calls.every(body => body.reasoning_effort === 'low'));
    assert.deepEqual(calls.map(body => body.max_completion_tokens), [512, 1200, 2400]);
  } finally { globalThis.fetch = originalFetch; }
});

test('repeated empty model output is bounded and reported as an error', async () => {
  const originalFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async (_url, options) => { calls++; return streamed(JSON.parse(options.body), ''); };
  try {
    const ai = await createAI({ profile: 'cloud', chatModel: 'openai/gpt-oss-20b', groqApiKey: 'test', ollamaTimeout: 1000 });
    await assert.rejects(async () => { for await (const _part of ai.stream([['human', 'Question']])) {} }, /returned no answer/);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test('a visibly truncated answer is not retried or silently treated as complete', async () => {
  const originalFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async (_url, options) => { calls++; return streamed(JSON.parse(options.body), 'An incomplete answer', 'length'); };
  try {
    const ai = await createAI({ profile: 'cloud', chatModel: 'openai/gpt-oss-20b', groqApiKey: 'test', ollamaTimeout: 1000 });
    let answer = '';
    await assert.rejects(async () => { for await (const part of ai.stream([['human', 'Question']])) answer += part; }, /length limit/);
    assert.equal(answer, 'An incomplete answer'); assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});
