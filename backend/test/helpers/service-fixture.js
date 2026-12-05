import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { readConfig } from '../../src/config/env.js';
import { createRuntime } from '../../src/runtime.js';

// Real service integration fixture: unique Mongo database, Redis key prefix,
// Qdrant collection prefix, and uploads. Never clears the user's application data.
export async function createServiceFixture({ ai, label = 'test' } = {}) {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const dir = await mkdtemp(path.join(root, `.synapse-${label}-`));
  const token = `synapse_test_${randomBytes(8).toString('hex')}`;
  await writeFile(path.join(dir, 'fixture.json'), JSON.stringify({ namespace: token, label }));
  const base = readConfig();
  const mongo = new URL(base.mongoUri); mongo.pathname = `/${token}`;
  const config = { ...base, dataDir: dir, mongoUri: mongo.toString(), cachePrefix: `${token}:`, collection: token, secret: randomBytes(48).toString('hex') };
  let runtime;
  try { runtime = await createRuntime(config, ai ? { ai } : {}); }
  catch (error) {
    if (path.dirname(path.resolve(dir)) !== path.resolve(root) || !path.basename(dir).startsWith(`.synapse-${label}-`)) throw new Error('Unsafe upload cleanup');
    await rm(dir, { recursive: true, force: true }); throw error;
  }
  let cleaned = false;
  return { ...runtime, async cleanup() {
    if (cleaned) return;
    await runtime.documents.close();
    if (runtime.store.connection.db.databaseName !== token || !token.startsWith('synapse_test_')) throw new Error('Unsafe test database cleanup');
    for (const { name } of (await runtime.rag.client.getCollections()).collections) if (name.startsWith(`${token}_`)) await runtime.rag.client.deleteCollection(name);
    const keys = [];
    for await (const batch of runtime.cache.client.scanIterator({ MATCH: `${token}:*`, COUNT: 100 })) keys.push(...(Array.isArray(batch) ? batch : [batch]));
    if (keys.length) await runtime.cache.client.del(keys);
    await runtime.store.connection.dropDatabase();
    await runtime.close();
    if (path.dirname(path.resolve(dir)) !== path.resolve(root) || !path.basename(dir).startsWith(`.synapse-${label}-`)) throw new Error('Unsafe upload cleanup');
    await rm(dir, { recursive: true, force: true });
    cleaned = true;
  } };
}
