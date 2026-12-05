import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const backendDir = fileURLToPath(new URL('../..', import.meta.url));
dotenv.config({ path: path.join(backendDir, '.env'), quiet: true });

export function readConfig() {
  const serverless = process.env.VERCEL === '1' || process.env.VERCEL === 'true';
  const profile = process.env.DEPLOYMENT_MODE || (serverless ? 'cloud' : 'local');
  if (!['cloud', 'local'].includes(profile)) throw new Error('DEPLOYMENT_MODE must be cloud or local.');
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('Set JWT_SECRET to a private random value of at least 32 characters. See docs/VERCEL.md for cloud setup, or run npm run setup locally.');
  if (process.env.STORAGE_MODE && process.env.STORAGE_MODE !== 'services') throw new Error('Synapse requires MongoDB, Redis, and Qdrant. Run npm run setup to update the previous configuration.');
  const productionOrigin = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const origin = process.env.APP_ORIGIN || (productionOrigin ? `https://${productionOrigin}` : 'http://localhost:5173');
  if (profile === 'cloud') {
    const required = ['MONGO_URI', 'QDRANT_URL', 'QDRANT_API_KEY', 'GROQ_API_KEY'];
    const missing = required.filter(key => !process.env[key]);
    if (missing.length) throw new Error(`Cloud demo configuration is missing: ${missing.join(', ')}. See docs/VERCEL.md.`);
    if (serverless && /localhost|127\.0\.0\.1|host\.docker\.internal/.test(`${process.env.MONGO_URI} ${process.env.QDRANT_URL}`)) throw new Error('The Vercel demo needs hosted MongoDB and Qdrant URLs, not laptop addresses.');
  }
  const cloudEmbedModel = process.env.CLOUD_EMBED_MODEL || 'sentence-transformers/all-minilm-l6-v2';
  if (profile === 'cloud' && !['sentence-transformers/all-minilm-l6-v2', 'intfloat/multilingual-e5-small'].includes(cloudEmbedModel)) throw new Error('CLOUD_EMBED_MODEL must be one of the supported free Qdrant embedding models.');
  return {
    profile, serverless,
    port: Number(process.env.PORT || 5000), host: process.env.HOST || '127.0.0.1',
    origin,
    allowedOrigins: [...new Set([origin, ...[process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean).map(host => `https://${host}`)])],
    dataDir: path.resolve(backendDir, process.env.DATA_DIR || '../data'),
    mode: 'services', secret, secureCookie: serverless || process.env.COOKIE_SECURE === 'true',
    ollamaUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    chatModel: profile === 'cloud' ? (process.env.GROQ_MODEL || 'llama-3.1-8b-instant') : (process.env.CHAT_MODEL || 'llama3.2:latest'),
    embedModel: profile === 'cloud' ? cloudEmbedModel : (process.env.EMBED_MODEL || 'nomic-embed-text'),
    embeddingProvider: profile === 'cloud' ? 'qdrant' : 'ollama',
    groqApiKey: process.env.GROQ_API_KEY,
    ollamaTimeout: profile === 'cloud' ? 90000 : Number(process.env.OLLAMA_TIMEOUT_MS || 300000),
    numGpu: Number(process.env.OLLAMA_NUM_GPU || 0),
    mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/synapse',
    redisUrl: process.env.REDIS_URL || (profile === 'cloud' ? undefined : 'redis://127.0.0.1:6379'),
    qdrantUrl: process.env.QDRANT_URL || 'http://127.0.0.1:6333',
    qdrantApiKey: process.env.QDRANT_API_KEY,
    collection: process.env.QDRANT_COLLECTION || 'synapse_docs',
    maxUploadBytes: 2 * 1024 * 1024, maxDocuments: 3, maxCharacters: 50000, maxChunks: 80,
    workspaceHours: 24, dailyQuestions: 20, globalDailyQuestions: 100,
  };
}
