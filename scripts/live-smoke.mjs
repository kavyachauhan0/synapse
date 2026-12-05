import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createServiceFixture } from '../backend/test/helpers/service-fixture.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = await createServiceFixture({ label: 'live' });
const { config, app } = fixture;
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let cookie;
async function call(route, body, form = false) {
  const response = await fetch(`${base}/api${route}`, { method: body ? 'POST' : 'GET', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body && !form ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: form ? body : JSON.stringify(body) } : {}) });
  if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
  assert.ok(response.ok, `${route}: ${response.status} ${await (!response.ok ? response.text() : Promise.resolve(''))}`);
  return response;
}
async function ask(question, mode = 'qa') {
  const response = await call('/chat', { question, mode });
  let buffer = '', answer = '', sources, done, tokens = 0, cached = false;
  for await (const part of response.body) {
    buffer += new TextDecoder().decode(part);
    let index;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, index); buffer = buffer.slice(index + 2);
      const event = block.match(/^event: (.+)/)?.[1], raw = block.match(/\ndata: (.+)/)?.[1];
      if (!raw) continue;
      const data = JSON.parse(raw);
      if (event === 'error') throw new Error(data.message);
      if (event === 'token') { answer += data.text; tokens++; }
      if (event === 'sources') sources = data;
      if (event === 'cache') cached = data.hit;
      if (event === 'done') done = data;
    }
  }
  assert.ok(done, 'Stream must finish with a done event'); assert.ok(answer.length > 20); assert.ok(sources?.length);
  return { answer, sources, tokens, cached, conversationId: done.conversationId };
}
try {
  const health = await (await call('/health')).json(); assert.equal(health.status, 'ready', 'Start Ollama and check installed model names.');
  console.log(`Using real Ollama models: ${config.chatModel} + ${config.embedModel}`);
  await call('/auth/guest', {});
  const form = new FormData(); form.append('file', new Blob([await readFile(path.join(root, 'examples', 'project-notes.md'))], { type: 'text/markdown' }), 'project-notes.md');
  const uploaded = await (await call('/documents', form, true)).json();
  const deadline = Date.now() + 300000;
  while (true) {
    const doc = (await (await call('/documents')).json()).documents.find(item => item.id === uploaded.document.id);
    if (doc.status === 'failed') throw new Error(doc.error);
    if (doc.status === 'ready') { console.log(`Document indexed: ${doc.chunks} passages`); break; }
    if (Date.now() > deadline) throw new Error('Indexing timeout');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  const query = 'What is the pilot budget for the Cedar project?';
  const qa = await ask(query);
  assert.match(qa.answer, /15[,.]?000/); assert.match(qa.answer, /\[\d+\]/); assert.ok(qa.tokens > 1, 'Real response should arrive in multiple stream chunks');
  console.log(`PASS live Q&A (${qa.tokens} streamed chunks): ${qa.answer.slice(0, 250)}`);
  const repeat = await ask(query); assert.equal(repeat.cached, true); console.log('PASS repeated question uses cached answer');
  const action = await ask('Extract the action items, owners, and deadlines from the Cedar project notes.', 'actions');
  assert.match(action.answer, /Priya/i); console.log(`PASS live action extraction: ${action.answer.slice(0, 350)}`);
  const summary = await ask('Summarize the scope and main risks in the Cedar project notes.', 'summarize');
  assert.match(summary.answer, /catalog|inventory|reservation/i); console.log(`PASS live summary: ${summary.answer.slice(0, 250)}`);
  const history = await (await call(`/conversations/${qa.conversationId}`)).json(); assert.equal(history.messages.length, 2);
  console.log('PASS conversation persisted with sources. Live smoke test complete.');
} finally {
  await new Promise(resolve => server.close(resolve)); await fixture.cleanup();
}
