import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createServer } from 'vite';
import { createServiceFixture } from '../backend/test/helpers/service-fixture.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const isolated = process.env.SYNAPSE_UI_ISOLATED === '1';
console.log(isolated ? 'Browser QA: explicit isolated test doubles; this does not measure provider/database integration.' : 'Browser QA: real local databases and ingestion.');
const fixture = isolated ? await (await import('../backend/test/helpers/browser-fixture.js')).createBrowserFixture() : await createServiceFixture({ label: 'browser' });
const { app } = fixture;
app.post('/__e2e_cleanup', async (_req, res) => {
  await fixture.cleanup();
  res.on('finish', () => { void stop(); });
  res.json({ cleaned: true });
});
console.log('Browser QA: starting isolated API');
const api = app.listen(5000, '127.0.0.1');
await new Promise((resolve, reject) => { api.once('listening', resolve); api.once('error', reject); });
console.log('Browser QA: API ready, preparing Vite');
// Start the frontend only after the API accepts requests; browser readiness covers both.
const web = await createServer({ root: path.join(root, 'frontend'), configFile: path.join(root, 'frontend', 'vite.config.js'), server: { host: '127.0.0.1' } });
console.log('Browser QA: starting Vite');
await web.listen(); web.printUrls();
let stopping = false;
async function stop() {
  if (stopping) return; stopping = true;
  // Vite may retain Windows watcher handles. Bound teardown after the test finishes.
  const deadline = setTimeout(() => process.exit(1), 10000); deadline.unref();
  await new Promise(resolve => api.close(resolve)); await fixture.cleanup(); await web.close();
  clearTimeout(deadline); process.exit(0);
}
process.on('SIGINT', stop); process.on('SIGTERM', stop);
