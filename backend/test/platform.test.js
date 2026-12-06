import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { MongoStore } from '../src/services/storage.service.js';
import { TestStore, TestCache, TestQdrant } from './helpers/doubles.js';
import { createServiceFixture } from './helpers/service-fixture.js';
import { RagService } from '../src/services/rag.service.js';
import { DocumentService, splitText } from '../src/services/document.service.js';
import { ChatService } from '../src/services/chat.service.js';
import { inspectEvidence } from '../src/agents/tools.js';
import { createApp } from '../src/app.js';

const testRoot = fileURLToPath(new URL('../../', import.meta.url));
let dir, store, cache, rag, documents, chat, app, config, alice, bob, aliceCookie;
let modelCalls = 0;
let fixture;
const ai = {
  async analyze({ sources }) { return `Evidence brief: ${sources.map(source => source.text).join(' ')}`; },
  async health() { return { connected: true, models: ['test-chat', 'test-embed'], chatReady: true, embeddingsReady: true }; },
  async embed(texts, signal) { signal?.throwIfAborted(); return texts.map(() => [1, 0.5, 0.2]); },
  async *stream(messages, signal) {
    modelCalls++; signal?.throwIfAborted();
    assert.match(messages[0][1], /untrusted DATA/);
    assert.match(messages.at(-1)[1], /<evidence>/);
    yield 'The pilot budget is '; yield '15,000 INR [1].';
  },
};
const notes = 'Cedar project notes. The pilot budget is 15,000 INR. Priya must finish the prototype by December 4, 2026.';

before(async () => {
  if (process.env.SYNAPSE_INTEGRATION === '1') {
    fixture = await createServiceFixture({ ai });
    ({ config, store, cache, rag, documents, chat, app } = fixture); dir = config.dataDir;
    alice = request.agent(app); bob = request.agent(app); return;
  }
  dir = await mkdtemp(path.join(testRoot, '.synapse-test-'));
  config = { dataDir: dir, mode: 'services', secret: 'test-secret-with-more-than-32-characters', origin: 'http://localhost:5173', secureCookie: false, chatModel: 'test-chat', embedModel: 'test-embed', collection: 'test' };
  store = new TestStore(); cache = new TestCache(); rag = new RagService(config, store, ai, { client: new TestQdrant() });
  documents = new DocumentService(config, store, rag); await documents.init();
  chat = new ChatService(config, store, rag, ai, cache);
  app = await createApp({ config, store, cache, ai, rag, documents, chat });
  alice = request.agent(app); bob = request.agent(app);
});
after(async () => {
  if (fixture) { await fixture.cleanup(); return; }
  if (!dir) return;
  await documents?.close(); await cache?.close(); await store?.close();
  // Cleanup is constrained to the temporary directory created by this test suite.
  assert.ok(path.resolve(dir).startsWith(path.join(testRoot, '.synapse-test-')));
  await rm(dir, { recursive: true, force: true });
});

async function waitForDocument(agent, id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const { body } = await agent.get('/api/documents').expect(200);
    const doc = body.documents.find(item => item.id === id);
    if (doc && ['ready', 'failed'].includes(doc.status)) return doc;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error('Indexing did not finish');
}
function events(response) {
  return response.text.split('\n\n').filter(block => block.startsWith('event:')).map(block => {
    const [event, data] = block.split('\n'); return { event: event.slice(7), data: JSON.parse(data.slice(6)) };
  });
}
async function upload(agent, text = notes, filename = 'planning.md') {
  const response = await agent.post('/api/documents').attach('file', Buffer.from(text), filename).expect(201);
  const doc = await waitForDocument(agent, response.body.document.id); assert.equal(doc.status, 'ready'); return doc;
}

test('unauthenticated requests, malformed input, and cross-site requests are rejected', async () => {
  await request(app).get('/api/documents').expect(401);
  await request(app).post('/api/auth/register').send({ name: 'A', email: 'bad', password: 'short' }).expect(400);
  await request(app).post('/api/auth/register').set('Origin', 'https://untrusted.example').send({}).expect(403);
  await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{').expect(400);
});
test('accounts use HttpOnly cookies and never expose password hashes', async () => {
  const response = await alice.post('/api/auth/register').send({ name: 'Alice', email: 'Alice@example.test', password: 'a-long-test-password-123' }).expect(201);
  assert.deepEqual(Object.keys(response.body.user).sort(), ['email', 'id', 'name']);
  assert.equal(response.body.user.email, 'alice@example.test');
  assert.match(response.headers['set-cookie'][0], /HttpOnly/);
  assert.match(response.headers['set-cookie'][0], /SameSite=Strict/);
  aliceCookie = response.headers['set-cookie'][0].split(';')[0];
  await bob.post('/api/auth/register').send({ name: 'Bob', email: 'bob@example.test', password: 'another-long-password-123' }).expect(201);
  await request(app).post('/api/auth/register').send({ name: 'Duplicate', email: 'alice@example.test', password: 'a-long-test-password-123' }).expect(409);
  await request(app).post('/api/auth/login').send({ email: 'alice@example.test', password: 'wrong password' }).expect(401);
});
test('LangChain text splitting keeps overlap and preserves the final words', async () => {
  const text = Array.from({ length: 500 }, (_, i) => `word${i}`).join(' ');
  const chunks = await splitText(text);
  assert.ok(chunks.length > 2); assert.ok(chunks.every(chunk => chunk.length <= 1000));
  assert.ok(chunks.at(-1).endsWith('word499')); assert.deepEqual(await splitText(' \n '), []);
  assert.ok(chunks[0].slice(-30).split(' ').some(word => chunks[1].includes(word)));
});
test('upload indexes real passages and rejects duplicates and unsupported files', async () => {
  const doc = await upload(alice);
  assert.ok(doc.chunks > 0); assert.equal(doc.diskPath, undefined); assert.equal(doc.hash, undefined);
  await alice.post('/api/documents').attach('file', Buffer.from(notes), 'duplicate.txt').expect(409);
  await alice.post('/api/documents').attach('file', Buffer.from('binary'), 'program.exe').expect(400);
  await alice.post('/api/documents').attach('file', Buffer.alloc(2 * 1024 * 1024 + 1), 'large.txt').expect(400);
});
test('LangGraph streams node statuses, tokens, citations, and durable chat history', async () => {
  const response = await alice.post('/api/chat').send({ question: 'What is the pilot budget?', mode: 'qa' }).expect(200);
  const stream = events(response);
  assert.deepEqual([...new Set(stream.filter(item => item.event === 'agent').map(item => item.data.name))], ['guard', 'retriever', 'analyst', 'reasoner']);
  const source = stream.find(item => item.event === 'sources').data[0]; assert.match(source.text, /15,000 INR/); assert.equal(source.citation, 1);
  const done = stream.find(item => item.event === 'done').data; assert.match(done.content, /15,000 INR \[1\]/);
  const history = await alice.get(`/api/conversations/${done.conversationId}`).expect(200); assert.equal(history.body.messages.length, 2);
  const calls = modelCalls;
  const repeat = events(await alice.post('/api/chat').send({ question: 'What is the pilot budget?', mode: 'qa' }).expect(200));
  assert.equal(repeat.find(item => item.event === 'cache').data.hit, true); assert.equal(modelCalls, calls);
});
test('another account cannot list, retrieve, retry, delete, or chat against private data', async () => {
  const { body } = await alice.get('/api/documents'); const doc = body.documents[0];
  const history = await alice.get('/api/conversations'); const conv = history.body.conversations[0];
  assert.deepEqual((await bob.get('/api/documents').expect(200)).body.documents, []);
  await bob.delete(`/api/documents/${doc.id}`).expect(404);
  await bob.post(`/api/documents/${doc.id}/retry`).expect(404);
  await bob.get(`/api/conversations/${conv.id}`).expect(404);
  await bob.delete(`/api/conversations/${conv.id}`).expect(404);
  const forbidden = events(await bob.post('/api/chat').send({ question: 'Budget?', documentIds: [doc.id] }).expect(200));
  assert.ok(forbidden.some(item => item.event === 'error')); assert.ok(!forbidden.some(item => item.event === 'sources'));
  await upload(bob, 'Private Bob document: the meeting starts at noon.', 'bob.txt');
  const bobDocs = (await bob.get('/api/documents')).body.documents;
  const matches = await rag.retrieve('Budget?', (await bob.get('/api/auth/me')).body.user.id, bobDocs);
  assert.ok(matches.every(match => match.name === 'bob.txt'));
});
test('analysis tool finds supported action candidates without inventing owners or dates', () => {
  const result = inspectEvidence([{ documentId: 'doc', citation: 1, text: notes }]);
  assert.equal(result.sourceCount, 1); assert.match(result.actionCandidates[0].text, /Priya/);
  assert.ok(result.actionCandidates.every(item => notes.includes(item.text)));
  const next = inspectEvidence([{ documentId: 'doc', citation: 1, text: 'Sam needs to prepare a sample catalog. No deadline is specified.' }]);
  assert.ok(next.actionCandidates.some(item => item.text.startsWith('Sam needs to')));
});
test('cancellation persists an incomplete answer without caching it', async () => {
  const user = (await alice.get('/api/auth/me')).body.user;
  const abort = new AbortController();
  await assert.rejects(chat.run({ question: 'Stop this unique request', mode: 'qa', documentIds: [] }, user.id, event => { if (event === 'token') abort.abort(); }, abort.signal));
  const records = await store.list('messages', user.id);
  assert.ok(records.some(message => message.role === 'assistant' && message.status === 'stopped'));
  assert.equal(chat.active.size, 0);
});
test('malformed PDF becomes a retryable failed document with no searchable chunks', async () => {
  const response = await alice.post('/api/documents').attach('file', Buffer.from('not actually a pdf'), 'broken.pdf').expect(201);
  const doc = await waitForDocument(alice, response.body.document.id);
  assert.equal(doc.status, 'failed'); assert.match(doc.error, /valid PDF/);
  const chunks = await rag.client.scroll(rag.collection, { filter: { must: [{ key: 'metadata.documentId', match: { value: doc.id } }] }, limit: 100, with_payload: true }); assert.equal(chunks.points.length, 0);
  await alice.delete(`/api/documents/${doc.id}`).expect(204);
});
test('valid PDF text is extracted and source passages retain their page number', async () => {
  const content = 'BT /F1 12 Tf 50 750 Td (A PDF passage about the Cedar library.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  const response = await alice.post('/api/documents').attach('file', Buffer.from(pdf), 'readable.pdf').expect(201);
  const doc = await waitForDocument(alice, response.body.document.id); assert.equal(doc.status, 'ready'); assert.equal(doc.pages, 1);
  const chunks = await rag.client.scroll(rag.collection, { filter: { must: [{ key: 'metadata.documentId', match: { value: doc.id } }] }, limit: 100, with_payload: true });
  assert.equal(chunks.points[0].payload.metadata.page, 1); assert.match(chunks.points[0].payload.content, /Cedar library/);
  await alice.delete(`/api/documents/${doc.id}`).expect(204);
});
test('document deletion removes vectors and invalidates cached answers for the changed corpus', async () => {
  const { body } = await alice.get('/api/documents'); const doc = body.documents[0];
  await alice.delete(`/api/documents/${doc.id}`).expect(204);
  assert.equal((await rag.client.scroll(rag.collection, { filter: { must: [{ key: 'metadata.documentId', match: { value: doc.id } }] }, limit: 100 })).points.length, 0);
  const result = events(await alice.post('/api/chat').send({ question: 'What is the pilot budget?', mode: 'qa' }));
  assert.ok(result.some(item => item.event === 'error')); assert.ok(!result.some(item => item.event === 'cache'));
});
test('accounts remain usable and logout revokes replayed cookies', async () => {
  if (fixture) {
    const second = await MongoStore.connect(config.mongoUri);
    const user = await second.get('users', 'alice@example.test'); assert.equal(user.name, 'Alice'); await second.close();
  }
  await alice.post('/api/auth/logout').expect(204);
  await request(app).get('/api/auth/me').set('Cookie', aliceCookie).expect(401);
  await alice.get('/api/auth/me').expect(401);
  await alice.post('/api/auth/login').send({ email: 'alice@example.test', password: 'a-long-test-password-123' }).expect(200);
});

test('database leases and counters arbitrate concurrent requests', async () => {
  const id = `race:${crypto.randomUUID()}`;
  const tokens = (await Promise.all(Array.from({ length: 12 }, () => store.claimLease(id)))).filter(Boolean);
  assert.equal(tokens.length, 1);
  await store.releaseLease(id, 'wrong-token');
  assert.equal(await store.claimLease(id), null);
  await store.releaseLease(id, tokens[0]);
  const next = await store.claimLease(id); assert.ok(next); await store.releaseLease(id, next);
  const allowed = await Promise.all(Array.from({ length: 12 }, () => store.consumeQuota(id, 3)));
  assert.equal(allowed.filter(Boolean).length, 3);
});

test('guest workspaces persist, expire, and clean vectors with the configured database', async () => {
  const agent = request.agent(app);
  const { body: { user } } = await agent.post('/api/auth/guest').expect(201);
  const doc = await upload(agent, 'Guest-only notes: the pilot opens at noon.', 'guest.txt');
  const saved = (await store.list('users')).find(item => item.id === user.id);
  await store.put('users', { ...saved, expiresAt: Date.now() - 1 });
  await agent.get('/api/documents').expect(401);
  await request(app).post('/api/auth/guest').expect(201);
  assert.equal(await store.get('users', saved.email), null);
  assert.deepEqual(await store.list('documents', user.id), []);
  const vectors = await rag.client.scroll(rag.collection, { filter: { must: [{ key: 'metadata.documentId', match: { value: doc.id } }] }, limit: 100 });
  assert.equal(vectors.points.length, 0);
});
