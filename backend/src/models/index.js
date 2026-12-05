import mongoose from 'mongoose';

const { Schema } = mongoose;
const id = { type: String, required: true, unique: true };
const owner = { type: String, required: true, index: true };
const date = { type: String, required: true };
const options = { versionKey: false, strict: 'throw' };

export function createModels(connection) {
  const user = new Schema({ id, name: { type: String, required: true, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true }, kind: { type: String, enum: ['account', 'guest'], default: 'account' }, expiresAt: Number, createdAt: date }, options);
  user.index({ kind: 1, expiresAt: 1 });
  const session = new Schema({ id, userId: owner, email: { type: String, required: true },
    expiresAt: { type: Number, required: true }, expireAt: { type: Date, required: true } }, options);
  session.index({ expireAt: 1 }, { expireAfterSeconds: 0 });
  const document = new Schema({ id, userId: owner, name: { type: String, required: true }, size: Number,
    type: { type: String, enum: ['pdf', 'txt', 'md'] }, diskPath: String, hash: String,
    status: { type: String, enum: ['queued', 'processing', 'ready', 'failed', 'deleting'], required: true },
    chunks: Number, indexedChunks: Number, pages: Number, characters: Number, embeddingModel: String,
    vectorCollection: String, createdAt: date, updatedAt: date, error: { type: String, default: null } }, options);
  document.add({ pagesContent: [{ _id: false, page: Number, text: { type: String, required: true } }] });
  document.index({ userId: 1, hash: 1 }, { unique: true });
  const conversation = new Schema({ id, userId: owner, title: { type: String, required: true }, createdAt: date, updatedAt: date }, options);
  conversation.index({ userId: 1, updatedAt: -1 });
  const message = new Schema({ id, userId: owner, conversationId: { type: String, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true }, content: { type: String, default: '' },
    mode: { type: String, enum: ['qa', 'summarize', 'actions'] },
    status: { type: String, enum: ['complete', 'stopped', 'failed'], required: true },
    sources: { type: [Schema.Types.Mixed], default: undefined }, elapsedMs: Number, cached: Boolean, createdAt: date }, options);
  message.index({ userId: 1, conversationId: 1, createdAt: 1 });
  const lease = new Schema({ id, token: { type: String, required: true }, expiresAt: { type: Date, required: true } }, options);
  lease.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const quota = new Schema({ id, count: { type: Number, required: true }, expiresAt: { type: Date, required: true } }, options);
  quota.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  return {
    users: connection.model('User', user), sessions: connection.model('Session', session),
    documents: connection.model('Document', document), conversations: connection.model('Conversation', conversation),
    messages: connection.model('Message', message),
    leases: connection.model('Lease', lease), quotas: connection.model('Quota', quota),
  };
}
