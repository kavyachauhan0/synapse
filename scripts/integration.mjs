import { spawn } from 'node:child_process';
import { readConfig } from '../backend/src/config/env.js';
import { checkServices } from './services.mjs';

const missing = (await checkServices(readConfig())).filter(check => !check.ready);
if (missing.length) {
  console.error(`Integration tests require real ${missing.map(check => check.name).join(', ')}. Start the configured services or check their connection URLs in backend/.env.`);
  process.exit(1);
}
const child = spawn(process.execPath, ['--test', '--test-concurrency=1', 'backend/test/platform.test.js'], {
  stdio: 'inherit', env: { ...process.env, SYNAPSE_INTEGRATION: '1' }, windowsHide: true,
});
child.on('exit', code => { process.exitCode = code ?? 1; });
