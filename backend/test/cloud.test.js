import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { readFile } from 'node:fs/promises';
import { TestStore, TestCache, TestQdrant } from './helpers/doubles.js';
import { createApp } from '../src/app.js';
import { createAI } from '../src/services/ai.service.js';
import { createCache } from '../src/services/cache.service.js';
import { DocumentService } from '../src/services/document.service.js';
import { ChatService } from '../src/services/chat.service.js';
import { RagService } from '../src/services/rag.service.js';

async function fixture(extra = {}) {
  const config = { profile: 'cloud', secret: 'cloud-test-secret-with-at-least-32-characters', origin: 'https://synapse.example', allowedOrigins: ['https://synapse.example'], secureCookie: false,
    chatModel: 'llama-3.1-8b-instant', embedModel: 'sentence-transformers/all-minilm-l6-v2', collection: 'cloud-test', workspaceHours: 24, dailyQuestions: 1, globalDailyQuestions: 100, ...extra };
  const store = new TestStore(), cache = new TestCache();
  const ai = { async embed() { throw new Error('Cloud must not use local embeddings'); }, async analyze() { return 'The budget is 42 [1].'; }, async *stream() { yield 'The budget is 42 [1].'; }, async health() { return { connected: true, chatReady: true, embeddingsReady: true }; } };
  const rag = new RagService(config, store, ai, { client: new TestQdrant() });
  const documents = new DocumentService(config, store, rag), chat = new ChatService(config, store, rag, ai, cache);
  const app = await createApp({ config, store, cache, ai, rag, documents, chat });
  return { config, store, cache, ai, rag, documents, chat, app };
}

test('cloud answers retain facts near the end of retrieved chunks in the real sample document', async () => {
  const { app, ai } = await fixture();
  let analystReceivedBudget = false, writerReceivedBudget = false;
  ai.analyze = async ({ sources }) => {
    const passage = sources.find(source => source.text.includes('The pilot budget is 15,000 INR.'));
    assert.ok(passage, 'Analyst must receive the budget at the end of the indexed chunk');
    assert.ok(passage.text.indexOf('15,000') >= 800, 'Regression must exercise evidence past the former cutoff');
    analystReceivedBudget = true;
    return 'The budget is stated in the source.';
  };
  ai.stream = async function* (messages) {
    const evidence = messages.at(-1)[1].split('<evidence>')[1].split('</evidence>')[0];
    assert.match(evidence, /The pilot budget is 15,000 INR\./);
    writerReceivedBudget = true;
    yield 'The pilot budget is 15,000 INR [1].';
  };
  const agent = request.agent(app);
  await agent.post('/api/auth/guest').expect(201);
  const sample = await readFile(new URL('../../examples/project-notes.md', import.meta.url));
  await agent.post('/api/documents').attach('file', sample, 'project-notes.md').expect(201);
  const response = await agent.post('/api/chat').send({ question: 'What is the pilot budget?' }).expect(200);
  assert.ok(analystReceivedBudget && writerReceivedBudget);
  assert.match(response.text, /event: done/);
  const sourceEvent = response.text.split('\n\n').find(block => block.startsWith('event: sources\n'));
  const sources = JSON.parse(sourceEvent.split('\ndata: ')[1]);
  assert.ok(sources.some(source => source.text.includes('The pilot budget is 15,000 INR.')));
});

test('guest entry needs no email and isolates documents; expired sessions cannot access data', async () => {
  const { app, store, rag } = await fixture();
  const alice = request.agent(app), bob = request.agent(app);
  const response = await alice.post('/api/auth/guest').expect(201);
  assert.equal(response.body.user.guest, true);
  assert.equal(response.body.user.email, undefined); assert.equal(response.body.user.passwordHash, undefined);
  assert.ok(response.body.user.expiresAt > Date.now());
  await bob.post('/api/auth/guest').expect(201);
  const result = await alice.post('/api/documents').attach('file', Buffer.from('The budget is 42. Alice owns the pilot.'), 'notes.txt').expect(201);
  assert.equal(result.body.document.status, 'ready');
  assert.equal(result.body.document.pagesContent, undefined);
  assert.deepEqual((await bob.get('/api/documents')).body.documents, []);
  await bob.delete(`/api/documents/${result.body.document.id}`).expect(404);
  const user = (await store.list('users')).find(record => record.id === response.body.user.id);
  await store.put('users', { ...user, expiresAt: Date.now() - 1 });
  await alice.get('/api/documents').expect(401);
  await request(app).post('/api/auth/guest').expect(201);
  assert.equal((await store.list('documents', user.id)).length, 0);
  assert.equal((await store.list('sessions', user.id)).length, 0);
  assert.equal(await store.get('users', user.email), null);
  assert.equal(rag.client.collections.get(rag.collection).points.size, 0);
  await request(app).post('/api/auth/register').send({}).expect(404);
});

test('cloud inference inserts text/model objects, uses 384 dimensions and keeps tenant filters', async () => {
  const { rag, config } = await fixture();
  await rag.index([{ id: crypto.randomUUID(), userId: 'alice', documentId: 'doc', name: 'notes.txt', text: 'The budget is 42.' }]);
  const result = await rag.retrieve('Budget?', 'alice', [{ id: 'doc', embeddingModel: config.embedModel }]);
  assert.equal(result[0].text, 'The budget is 42.');
  assert.equal(rag.client.collections.get(rag.collection).config.params.vectors.size, 384);
  const upsert = rag.client.requests.find(item => item.operation === 'upsert');
  assert.deepEqual(upsert.points[0].vector, { text: 'The budget is 42.', model: config.embedModel });
  const query = rag.client.requests.find(item => item.operation === 'query');
  assert.deepEqual(query.query, { text: 'Budget?', model: config.embedModel });
  assert.equal(query.filter.must[0].match.value, 'alice');
  assert.equal(query.limit, 12);
  assert.deepEqual(await rag.retrieve('Budget?', 'bob', [{ id: 'doc', embeddingModel: config.embedModel }]), []);
});

test('uploads finish before returning and can be re-indexed by a fresh function without source files', async () => {
  const { app, config, store, rag } = await fixture();
  const agent = request.agent(app);
  const { body: { user } } = await agent.post('/api/auth/guest').expect(201);
  const { body: { document } } = await agent.post('/api/documents').attach('file', Buffer.from('The budget is 42.'), 'source.md').expect(201);
  const saved = await store.get('documents', document.id, user.id);
  assert.equal(saved.diskPath, undefined); assert.equal(saved.pagesContent[0].text, 'The budget is 42.');
  const freshFunction = new DocumentService(config, store, rag);
  assert.equal((await freshFunction.retry(document.id, user.id)).status, 'ready');
  const lease = await store.claimLease(`documents:${user.id}`);
  await agent.post('/api/documents').attach('file', Buffer.from('Another document.'), 'busy.txt').expect(409);
  await store.releaseLease(`documents:${user.id}`, lease);
  await agent.post('/api/documents').attach('file', Buffer.from('A'.repeat(50001)), 'too-long.txt').expect(201).then(response => assert.equal(response.body.document.status, 'failed'));
  const tooLong = (await store.list('documents', user.id)).find(doc => doc.name === 'too-long.txt');
  assert.equal(tooLong.pagesContent, undefined);
  await agent.post('/api/documents').attach('file', Buffer.from('Third file.'), 'third.txt').expect(201);
  await agent.post('/api/documents').attach('file', Buffer.from('Fourth file.'), 'fourth.txt').expect(400);
});

test('Mongo-backed quotas and generation locks apply across function instances', async () => {
  const { app, config, store, rag, ai, cache, chat } = await fixture();
  const agent = request.agent(app);
  const { body: { user } } = await agent.post('/api/auth/guest').expect(201);
  await agent.post('/api/documents').attach('file', Buffer.from('The budget is 42.'), 'source.txt').expect(201);
  const input = { question: 'Budget?', documentIds: [], mode: 'qa' };
  const lock = await store.claimLease(`chat:${user.id}`);
  const second = new ChatService(config, store, rag, ai, cache);
  await assert.rejects(second.run(input, user.id, () => {}), /already running/);
  assert.equal(second.active.size, 0);
  await store.releaseLease(`chat:${user.id}`, lock);
  const events = [];
  await chat.run(input, user.id, (event, data) => events.push([event, data]));
  assert.ok(events.some(([event]) => event === 'done'));
  // Cached repeats do not spend the hosted model allowance.
  await second.run(input, user.id, () => {});
  await assert.rejects(second.run({ ...input, question: 'Who owns this?' }, user.id, () => {}), /daily question allowance/);
});

test('optional Redis outage does not disable a configured cloud workspace', async () => {
  const runtime = await fixture();
  const cache = await createCache({ profile: 'cloud' });
  assert.equal(await cache.get('missing'), null); assert.equal(await cache.ping(), false);
  const app = await createApp({ ...runtime, cache });
  const response = await request(app).get('/api/health/ready').expect(200);
  assert.equal(response.body.status, 'ready'); assert.equal(response.body.services.cache, false);
  assert.equal(response.body.profile, 'cloud'); assert.equal(response.body.ollama, undefined);
});

test('deployed origin is allowed while cross-site guest creation is rejected', async () => {
  const runtime = await fixture({ secureCookie: true });
  const response = await request(runtime.app).post('/api/auth/guest').set('Origin', 'https://synapse.example').expect(201);
  assert.match(response.headers['set-cookie'][0], /Secure/);
  await request(runtime.app).post('/api/auth/guest').set('Origin', 'https://another.example').expect(403);
});

test('hosted LangChain model adapter loads without Ollama or a local embedding runtime', async () => {
  const ai = await createAI({ profile: 'cloud', groqApiKey: 'test-key', chatModel: 'llama-3.1-8b-instant', ollamaTimeout: 1000 });
  assert.equal(typeof ai.stream, 'function');
  await assert.rejects(ai.embed(['text']), /inside Qdrant/);
});

test('hosted analyst and streamed writer use Groq protocol through the installed LangChain adapter', async () => {
  const originalFetch = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /^https:\/\/api\.groq\.com\/openai\/v1\/chat\/completions$/);
    const body = JSON.parse(options.body); calls.push(body);
    if (!body.stream) return Response.json({ id: 'test-analyst', object: 'chat.completion', created: 1, model: body.model,
      choices: [{ index: 0, message: { role: 'assistant', content: 'The budget is 42 [1].' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 } });
    const events = [
      { id: 'test-writer', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Budget: ' }, finish_reason: null }] },
      { id: 'test-writer', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { content: '42 [1].' }, finish_reason: null }] },
      { id: 'test-writer', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
    ];
    return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  };
  try {
    const ai = await createAI({ profile: 'cloud', groqApiKey: 'test-key', chatModel: 'llama-3.1-8b-instant', ollamaTimeout: 1000 });
    const brief = await ai.analyze({ question: 'Budget?', mode: 'qa', sources: [{ citation: 1, name: 'notes.txt', text: 'The budget is 42.' }], analysis: {} });
    assert.match(brief, /42/);
    let answer = ''; for await (const chunk of ai.stream([['human', 'Budget?']])) answer += chunk;
    assert.equal(answer, 'Budget: 42 [1].'); assert.equal(calls.length, 2);
    assert.equal(calls[0].model, 'llama-3.1-8b-instant');
    assert.equal(calls[0].max_completion_tokens, 180); assert.equal(calls[1].max_completion_tokens, 550);
  } finally { globalThis.fetch = originalFetch; }
});
