import { QdrantClient } from '@qdrant/js-client-rest';
import { QdrantVectorStore } from '@langchain/qdrant';
import { Document } from '@langchain/core/documents';
import { Embeddings } from '@langchain/core/embeddings';
import { createHash } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { questionPlan } from '../utils/document-text.js';
import { mentionedDocuments, textChunks, sectionSources, pageSources, overviewSources, keywordRanking, fuseSources } from './retrieval.js';

class SynapseEmbeddings extends Embeddings {
  constructor(ai, signal) { super({ maxConcurrency: 1 }); this.ai = ai; this.signal = signal; }
  embedDocuments(texts) { return this.ai.embed(texts.map(text => `search_document: ${text}`), this.signal); }
  async embedQuery(text) { return (await this.ai.embed([`search_query: ${text}`], this.signal))[0]; }
}

// Qdrant's inference objects keep embedding computation off the Vercel function.
// This LangChain adapter preserves Document/filter semantics with cloud-native queries.
class CloudQdrantStore extends QdrantVectorStore {
  constructor(embeddings, options, model, signal) { super(embeddings, options); this.inferenceModel = model; this.operationSignal = signal; }
  async addDocuments(documents) {
    this.operationSignal?.throwIfAborted();
    await this.client.upsert(this.collectionName, { wait: true, points: documents.map(doc => ({
      id: doc.id, vector: { text: doc.pageContent, model: this.inferenceModel },
      payload: { content: doc.pageContent, metadata: doc.metadata },
    })) });
    this.operationSignal?.throwIfAborted();
    return documents.map(doc => doc.id);
  }
  async similaritySearchWithScore(query, k, filter) {
    this.operationSignal?.throwIfAborted();
    const result = await this.client.query(this.collectionName, { query: { text: query, model: this.inferenceModel }, filter, limit: k, with_payload: true, with_vector: false });
    this.operationSignal?.throwIfAborted();
    return result.points.map(point => [new Document({ id: String(point.id), pageContent: point.payload.content, metadata: point.payload.metadata }), point.score]);
  }
}

// All vectors and passage content live in Qdrant through LangChain's integration.
export class RagService {
  constructor(config, _store, ai, { client } = {}) {
    this.config = config; this.ai = ai;
    this.collection = `${config.collection}_${createHash('sha256').update(config.embedModel).digest('hex').slice(0, 8)}`;
    this.client = client || new QdrantClient({ url: config.qdrantUrl, apiKey: config.qdrantApiKey, timeout: 30000, checkCompatibility: false });
  }
  vectorStore(signal) {
    const options = {
      client: this.client, collectionName: this.collection, contentPayloadKey: 'content', metadataPayloadKey: 'metadata',
    };
    const embeddings = new SynapseEmbeddings(this.ai, signal);
    return this.config.profile === 'cloud' ? new CloudQdrantStore(embeddings, options, this.config.embedModel, signal) : new QdrantVectorStore(embeddings, options);
  }
  async ensureCollection(size) {
    const { exists } = await this.client.collectionExists(this.collection);
    if (!exists) {
      try { await this.client.createCollection(this.collection, { vectors: { size, distance: 'Cosine' } }); }
      catch (error) { if (error.status !== 409 && error.statusCode !== 409) throw error; }
      await this.client.createPayloadIndex(this.collection, { field_name: 'metadata.userId', field_schema: 'keyword', wait: true });
      await this.client.createPayloadIndex(this.collection, { field_name: 'metadata.documentId', field_schema: 'keyword', wait: true });
    } else {
      const collection = await this.client.getCollection(this.collection);
      if (collection.config.params.vectors.size !== size) throw new AppError(409, 'Embedding dimensions changed. Choose a new QDRANT_COLLECTION and re-index documents.');
    }
  }
  async index(chunks, onProgress, signal) {
    const vectorStore = this.vectorStore(signal);
    if (this.config.profile === 'cloud') await this.ensureCollection(384);
    for (let offset = 0; offset < chunks.length; offset += 8) {
      const batch = chunks.slice(offset, offset + 8);
      signal?.throwIfAborted();
      const documents = batch.map(({ text, ...metadata }) => new Document({ id: metadata.id, pageContent: text, metadata }));
      if (this.config.profile === 'cloud') await vectorStore.addDocuments(documents);
      else {
        const vectors = await vectorStore.embeddings.embedDocuments(batch.map(chunk => chunk.text));
        await this.ensureCollection(vectors[0].length);
        await vectorStore.addVectors(vectors, documents);
      }
      await onProgress?.(Math.min(offset + batch.length, chunks.length));
    }
  }
  async remove(userId, documentId, previousCollection) {
    for (const collection of new Set([this.collection, previousCollection].filter(Boolean))) {
      const { exists } = await this.client.collectionExists(collection);
      if (exists) await this.client.delete(collection, { wait: true, filter: { must: [
        { key: 'metadata.userId', match: { value: userId } }, { key: 'metadata.documentId', match: { value: documentId } },
      ] } });
    }
  }
  async retrieve(query, userId, documents, signal, k = 6, options = {}) {
    documents = documents.filter(doc => !doc.userId || doc.userId === userId);
    if (!documents.length) return [];
    if (documents.some(doc => doc.embeddingModel !== this.config.embedModel)) throw new AppError(409, 'The embedding model changed. Re-index your documents before asking questions.');
    const question = options.question || query;
    const plan = questionPlan(question, options.mode);
    documents = mentionedDocuments(question, documents);
    if (plan.kind === 'section') {
      const sections = await sectionSources(documents, plan, signal);
      if (sections.length || plan.direct) return sections;
      // A conceptual question can mention "methods" without asking for a labeled
      // Methods section. Keep ordinary search available when that heading is absent.
    }
    if (plan.kind === 'page') return pageSources(documents, plan);
    const chunks = await textChunks(documents, signal);
    if (plan.kind === 'overview' || plan.kind === 'actions') return overviewSources(chunks, documents, plan.kind);
    const matches = await this.vectorStore(signal).similaritySearchWithScore(query, Math.max(k, 12), { must: [
      { key: 'metadata.userId', match: { value: userId } },
      { key: 'metadata.documentId', match: { any: documents.map(doc => doc.id) } },
    ] });
    const semantic = matches.filter(([, score]) => score >= 0.15).map(([doc, score]) => ({
      ...doc.metadata, id: doc.id, text: doc.pageContent, score, retrieval: 'semantic',
    }));
    return fuseSources(semantic, keywordRanking(query, chunks), k);
  }
  async ping() { await this.client.getCollections(); return true; }
}
