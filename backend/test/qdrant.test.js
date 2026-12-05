import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RagService } from '../src/services/rag.service.js';
import { TestQdrant } from './helpers/doubles.js';

test('LangChain Qdrant integration preserves owner filters, metadata, and deletion scope', async () => {
  const client = new TestQdrant();
  const rag = new RagService({ collection: 'test', embedModel: 'embed' }, {}, { async embed(texts) { return texts.map(() => [1, 2, 3]); } }, { client });
  await rag.index([{ id: 'point', userId: 'alice', documentId: 'document-1', name: 'notes.md', text: 'Evidence' }]);
  const source = await rag.retrieve('Question', 'alice', [{ id: 'document-1', embeddingModel: 'embed' }]);
  assert.equal(source[0].citation, 1); assert.equal(source[0].text, 'Evidence');
  const query = client.requests.find(req => req.operation === 'query');
  assert.deepEqual(query.filter.must, [{ key: 'metadata.userId', match: { value: 'alice' } }, { key: 'metadata.documentId', match: { any: ['document-1'] } }]);
  const upsert = client.requests.find(req => req.operation === 'upsert');
  assert.equal(upsert.wait, true); assert.equal(upsert.points[0].payload.metadata.userId, 'alice');
  assert.equal(upsert.points[0].payload.content, 'Evidence');
  await rag.remove('alice', 'document-1');
  assert.equal(client.collections.get(rag.collection).points.size, 0);
  const deletion = client.requests.find(req => req.operation === 'delete');
  assert.ok(deletion.filter.must.some(filter => filter.key === 'metadata.userId' && filter.match.value === 'alice'));
});
