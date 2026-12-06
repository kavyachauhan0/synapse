import { createHash } from 'node:crypto';
import { v4 as randomUUID } from 'uuid';
import { AppError } from '../utils/errors.js';
import { createAgentGraph } from '../agents/graph.js';
import { assessRequest, PIPELINE_VERSION } from '../agents/guardrails.js';

export class ChatService {
  constructor(config, store, rag, ai, cache) {
    Object.assign(this, { config, store, rag, ai, cache });
    this.active = new Map();
  }
  async run(input, userId, emit, signal) {
    if (this.active.has(userId)) throw new AppError(409, 'An answer is already running. Stop it before sending another question.');
    if (this.active.size >= 2) throw new AppError(429, 'Synapse is busy. Please try again in a moment.');
    this.active.set(userId, true);
    let lease;
    let conversation, answer = '', sources = [], history = [];
    let started = false;
    const start = Date.now();
    const relay = (event, data) => {
      if (event === 'token') answer += data.text;
      if (event === 'sources') sources = data;
      emit(event, data);
    };
    try {
      lease = await this.store.claimLease(`chat:${userId}`, 280);
      if (!lease) throw new AppError(409, 'An answer is already running in this workspace. Please wait a moment.');
      const docs = (await this.store.list('documents', userId)).filter(doc => doc.status === 'ready');
      const documents = input.documentIds.length ? docs.filter(doc => input.documentIds.includes(doc.id)) : docs;
      if (input.documentIds.some(id => !documents.some(doc => doc.id === id))) throw new AppError(400, 'One of the selected documents is unavailable. Refresh your library.');
      if (!documents.length) throw new AppError(400, 'Upload and index a document before asking a question.');
      if (input.conversationId) {
        conversation = await this.store.get('conversations', input.conversationId, userId);
        if (!conversation) throw new AppError(404, 'Conversation not found.');
        history = (await this.store.list('messages', userId)).filter(message => message.conversationId === conversation.id && message.status === 'complete').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      } else {
        conversation = { id: randomUUID(), userId, title: input.question.slice(0, 65), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      }
      await this.store.put('conversations', conversation);
      await this.store.put('messages', { id: randomUUID(), userId, conversationId: conversation.id, role: 'user', content: input.question, mode: input.mode, status: 'complete', createdAt: new Date().toISOString() });
      started = true;
      emit('meta', { conversationId: conversation.id });
      const key = createHash('sha256').update(JSON.stringify({
        userId, question: input.question, mode: input.mode, model: this.config.chatModel, embeddingModel: this.config.embedModel,
        corpus: documents.map(doc => [doc.id, doc.updatedAt]).sort(),
        history: history.slice(-4).map(message => [message.role, message.content]), version: PIPELINE_VERSION,
      })).digest('hex');
      const cached = await this.cache.get(key).catch(() => null);
      if (cached) {
        emit('cache', { hit: true }); relay('sources', cached.sources); relay('token', { text: cached.answer });
      } else {
        emit('cache', { hit: false });
        if (this.config.profile === 'cloud' && !assessRequest(input.question).blocked) {
          const day = new Date().toISOString().slice(0, 10);
          if (!await this.store.consumeQuota(`questions:${userId}:${day}`, this.config.dailyQuestions ?? 20)) throw new AppError(429, 'This workspace has used its daily question allowance. Please try again tomorrow.');
          if (!await this.store.consumeQuota(`questions:global:${day}`, this.config.globalDailyQuestions ?? 100)) throw new AppError(429, 'The shared demo AI allowance has been reached. Please try again tomorrow.');
        }
        const graph = createAgentGraph({ rag: this.rag, ai: this.ai, emit: relay, signal, config: this.config });
        await graph.invoke({ ...input, userId, documents, history }, { signal });
        signal?.throwIfAborted();
        if (answer.trim()) await this.cache.set(key, { answer, sources }).catch(error => console.error('Cache write:', error.message));
      }
      signal?.throwIfAborted();
      if (!answer.trim()) throw new AppError(502, 'The model returned an empty answer. Please try again.');
      const assistant = { id: randomUUID(), userId, conversationId: conversation.id, role: 'assistant', content: answer, sources, mode: input.mode, status: 'complete', elapsedMs: Date.now() - start, cached: !!cached, createdAt: new Date().toISOString() };
      await this.store.put('messages', assistant);
      await this.store.put('conversations', { ...conversation, updatedAt: new Date().toISOString() });
      emit('done', assistant);
    } catch (error) {
      if (started) await this.store.put('messages', { id: randomUUID(), userId, conversationId: conversation.id, role: 'assistant', content: answer || (signal?.aborted ? 'Generation stopped.' : 'Generation failed. Please try again.'), sources, mode: input.mode, status: signal?.aborted ? 'stopped' : 'failed', createdAt: new Date().toISOString() });
      throw error;
    } finally {
      this.active.delete(userId);
      if (lease) await this.store.releaseLease(`chat:${userId}`, lease);
    }
  }
}
