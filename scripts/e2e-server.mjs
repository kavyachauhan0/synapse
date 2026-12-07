import { spawn } from 'node:child_process';
import path from 'node:path';
import { createServer } from 'vite';
import { root, python } from './python.mjs';

console.log('Browser QA: Python API with explicit test doubles; real services are checked separately.');
let web;
const api = spawn(python, ['-m', 'backend.tests.browser_server'], {
  cwd: root, env: { ...process.env, SYNAPSE_UI_ISOLATED: '1' }, stdio: 'inherit', windowsHide: true,
});
api.on('error', error => { console.error(error.message); process.exit(1); });
let exited = false;
api.on('exit', () => { exited = true; if (web) void stop(); });
for (let i = 0; ; i++) {
  if (exited || i > 100) throw new Error('Python browser-test API did not start.');
  try { if ((await fetch('http://127.0.0.1:5000/api/health/live')).ok) break; } catch {}
  await new Promise(resolve => setTimeout(resolve, 200));
}
web = await createServer({ root: path.join(root, 'frontend'), configFile: path.join(root, 'frontend/vite.config.js'), server: { host: '127.0.0.1' } });
await web.listen(); web.printUrls();
let stopping = false;
async function stop() {
  if (stopping) return; stopping = true;
  const deadline = setTimeout(() => process.exit(1), 5000); deadline.unref();
  api.kill('SIGTERM'); await web.close(); clearTimeout(deadline); process.exit(0);
}
process.on('SIGINT', stop); process.on('SIGTERM', stop);
