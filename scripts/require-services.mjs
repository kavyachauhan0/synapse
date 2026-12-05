import { readConfig } from '../backend/src/config/env.js';
import { checkServices } from './services.mjs';

try {
  const config = readConfig();
  const checks = await checkServices(config);
  const missing = checks.filter(check => !check.ready && !check.optional);
  if (missing.length && config.profile === 'cloud') throw new Error(`${missing.map(check => check.name).join(', ')} is unavailable. Check managed service URLs and credentials; see docs/VERCEL.md.`);
  if (missing.length) throw new Error(`${missing.map(check => check.name).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not reachable.\nStart the configured services or check their connection URLs in backend/.env.\nRun npm.cmd run doctor for the full system check.`);
  console.log(config.profile === 'cloud' ? 'Hosted databases ready. Redis is optional for the demo.' : 'Required services ready: MongoDB, Redis, Qdrant.');
} catch (error) { console.error(`Synapse cannot start yet. ${error.message}`); process.exitCode = 1; }
