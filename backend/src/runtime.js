import { createStore } from './services/storage.service.js';
import { createCache } from './services/cache.service.js';
import { createAI } from './services/ai.service.js';
import { RagService } from './services/rag.service.js';
import { DocumentService } from './services/document.service.js';
import { ChatService } from './services/chat.service.js';
import { createApp } from './app.js';

export async function createRuntime(config, overrides = {}) {
  let store, cache, documents;
  try {
    store = await createStore(config);
    cache = await createCache(config);
    const ai = overrides.ai || await createAI(config);
    const rag = new RagService(config, store, ai);
    await rag.ping();
    documents = new DocumentService(config, store, rag);
    await documents.init();
    const chat = new ChatService(config, store, rag, ai, cache);
    const app = await createApp({ config, store, cache, ai, rag, documents, chat });
    return { config, store, cache, ai, rag, documents, chat, app,
      async close() { await documents.close(); await cache.close(); await store.close(); },
    };
  } catch (error) {
    await documents?.close().catch(() => {});
    await cache?.close().catch(() => {});
    await store?.close().catch(() => {});
    throw error;
  }
}
