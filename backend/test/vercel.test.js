import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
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

test('API readiness and text processing work even when native PDF imports are unavailable', () => {
  const appUrl = new URL('../src/app.js', import.meta.url).href;
  const documentsUrl = new URL('../src/services/document.service.js', import.meta.url).href;
  const runtimeUrl = new URL('../src/runtime.js', import.meta.url).href;
  const script = `
    import { registerHooks } from 'node:module';
    import { createServer } from 'node:http';
    import assert from 'node:assert/strict';
    registerHooks({ resolve(specifier, context, next) {
      if (/^(pdf-parse(?:\\/|$)|@napi-rs\\/canvas)/.test(specifier)) throw new Error('Native PDF dependency intentionally unavailable');
      return next(specifier, context);
    }});
    await import(${JSON.stringify(runtimeUrl)});
    const { createApp } = await import(${JSON.stringify(appUrl)});
    const { DocumentService } = await import(${JSON.stringify(documentsUrl)});
    const documents = new DocumentService({}, {}, {});
    assert.deepEqual(await documents.extract(Buffer.from('Plain text evidence.'), 'txt'), [{ page: null, text: 'Plain text evidence.' }]);
    const healthy = { async ping() { return true; } };
    const app = await createApp({ config: { profile: 'cloud', origin: 'http://localhost', secret: 'test' },
      store: healthy, cache: healthy, rag: healthy, documents, chat: {},
      ai: { async health() { return { connected: true, chatReady: true, embeddingsReady: true }; } }
    });
    const server = createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/health/ready');
      assert.equal(response.status, 200); assert.equal((await response.json()).status, 'ready');
    } finally { await new Promise(resolve => server.close(resolve)); }
    console.log('PDF isolation verified');
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 20000, windowsHide: true });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.match(result.stdout, /PDF isolation verified/);
});
