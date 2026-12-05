import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHandler } from '../../api/index.js';

test('Vercel handler returns a safe startup error, retries initialization, and reuses warm connections', async () => {
  let attempts = 0;
  const handler = createHandler({ getConfig: () => ({}), startRuntime: async () => {
    attempts++;
    if (attempts === 1) throw new Error('private connection details');
    return { app: (req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ route: req.url })); } };
  } });
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const failed = await fetch(`${base}/api/documents`);
    assert.equal(failed.status, 503); assert.equal(failed.headers.get('cache-control'), 'no-store');
    const error = await failed.text(); assert.ok(!error.includes('private connection details'));
    const ready = await fetch(`${base}/api/documents`); assert.equal(ready.status, 200); assert.equal((await ready.json()).route, '/api/documents');
    await fetch(`${base}/api/health`); assert.equal(attempts, 2);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
