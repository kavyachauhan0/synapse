// Explicit browser-test harness. Product startup never imports this module.
import { TestStore, TestCache, TestQdrant } from './doubles.js';
import { RagService } from '../../src/services/rag.service.js';
import { DocumentService } from '../../src/services/document.service.js';
import { ChatService } from '../../src/services/chat.service.js';
import { createApp } from '../../src/app.js';

export async function createBrowserFixture() {
  const config = { profile: 'local', secret: 'isolated-browser-test-secret-at-least-32-characters',
    origin: 'http://127.0.0.1:5173', chatModel: 'controlled-test-model', embedModel: 'controlled-test-embeddings', collection: 'isolated-browser' };
  const store = new TestStore(), cache = new TestCache();
  const ai = { async embed(texts) { return texts.map(() => [1, 0, 0]); }, async analyze() { return 'Use the supplied evidence.'; },
    async *stream() { yield 'A controlled browser-test answer [1].'; }, async health() { return { connected: true, chatReady: true, embeddingsReady: true }; } };
  const rag = new RagService(config, store, ai, { client: new TestQdrant() });
  const documents = new DocumentService(config, store, rag), chat = new ChatService(config, store, rag, ai, cache);
  return { app: await createApp({ config, store, cache, ai, rag, documents, chat }), async cleanup() {} };
}
