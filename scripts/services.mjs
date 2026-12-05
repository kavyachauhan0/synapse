import mongoose from 'mongoose';
import { createClient } from 'redis';
import { QdrantClient } from '@qdrant/js-client-rest';

export async function checkServices(config) {
  const probes = {
    MongoDB: async () => {
      const connection = mongoose.createConnection(config.mongoUri, { serverSelectionTimeoutMS: 3000 });
      try { await connection.asPromise(); await connection.db.admin().ping(); }
      finally { await connection.close().catch(() => {}); }
    },
    Redis: async () => {
      const client = createClient({ url: config.redisUrl, socket: { connectTimeout: 3000, reconnectStrategy: false } });
      client.on('error', () => {});
      try { await client.connect(); await client.ping(); }
      finally { if (client.isOpen) client.destroy(); }
    },
    Qdrant: async () => { await new QdrantClient({ url: config.qdrantUrl, apiKey: config.qdrantApiKey, timeout: 3000, checkCompatibility: false }).getCollections(); },
  };
  return Promise.all(Object.entries(probes).map(async ([name, probe]) => {
    const optional = name === 'Redis' && config.profile === 'cloud';
    if (optional && !config.redisUrl) return { name, ready: false, optional: true };
    try { await probe(); return { name, ready: true, optional }; }
    catch (error) { return { name, ready: false, optional, error: error.message }; }
  }));
}
