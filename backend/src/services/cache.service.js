import { createClient } from 'redis';

// Local development requires Redis; the hosted demo can continue without caching.
export async function createCache(config) {
  const unavailable = { available: false, async get() { return null; }, async set() {}, async ping() { return false; }, async close() {} };
  if (config.profile === 'cloud' && !config.redisUrl) return unavailable;
  const client = createClient({ url: config.redisUrl, disableOfflineQueue: true, socket: { connectTimeout: 3000, reconnectStrategy: false } });
  client.on('error', error => console.error('Redis:', error.message));
  try { await client.connect(); }
  catch (error) { if (client.isOpen) client.destroy(); if (config.profile === 'cloud') return unavailable; throw error; }
  const prefix = config.cachePrefix || 'synapse:';
  return {
    client, prefix, available: true,
    async get(key) { const value = await client.get(`${prefix}${key}`); return value ? JSON.parse(value) : null; },
    async set(key, value, seconds = 900) { await client.set(`${prefix}${key}`, JSON.stringify(value), { EX: seconds }); },
    async ping() { return (await client.ping()) === 'PONG'; },
    async close() { if (client.isOpen) await client.quit(); },
  };
}
