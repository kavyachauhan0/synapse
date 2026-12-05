import { AppError, publicError } from '../utils/errors.js';
import { chatSchema } from '../utils/validation.js';

export function chatController({ store, chat }) {
  return {
    async list(req, res) { res.json({ conversations: (await store.list('conversations', req.user.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) }); },
    async get(req, res) {
      const conversation = await store.get('conversations', req.params.id, req.user.id);
      if (!conversation) throw new AppError(404, 'Conversation not found.');
      const messages = (await store.list('messages', req.user.id)).filter(message => message.conversationId === conversation.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      res.json({ conversation, messages });
    },
    async remove(req, res) {
      if (chat.active.has(req.user.id)) throw new AppError(409, 'Stop the running answer before deleting a conversation.');
      const lease = await store.claimLease(`chat:${req.user.id}`, 280);
      if (!lease) throw new AppError(409, 'Stop the running answer before deleting a conversation.');
      try {
        if (!await store.get('conversations', req.params.id, req.user.id)) throw new AppError(404, 'Conversation not found.');
        for (const message of await store.list('messages', req.user.id)) if (message.conversationId === req.params.id) await store.remove('messages', message.id, req.user.id);
        await store.remove('conversations', req.params.id, req.user.id); res.status(204).end();
      } finally { await store.releaseLease(`chat:${req.user.id}`, lease); }
    },
    async stream(req, res) {
      const input = chatSchema.parse(req.body);
      res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.flushHeaders();
      const controller = new AbortController();
      const emit = (event, data) => { if (!res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
      const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 15000);
      res.on('close', () => { if (!res.writableEnded) controller.abort(); });
      try { await chat.run(input, req.user.id, emit, AbortSignal.any([controller.signal, AbortSignal.timeout(240000)])); }
      catch (error) { if (!controller.signal.aborted) { console.error('Chat:', error); emit('error', { message: publicError(error) }); } }
      finally { clearInterval(heartbeat); res.end(); }
    },
  };
}
