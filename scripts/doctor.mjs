import os from 'node:os';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../backend/src/config/env.js';
import { checkServices } from './services.mjs';
import { checkDockerCompose } from './docker-cli.mjs';
import { createAI } from '../backend/src/services/ai.service.js';

let failed = false;
function report(ok, message) { console.log(`${ok ? 'OK  ' : 'FIX '} ${message}`); if (!ok) failed = true; }
console.log('\nSynapse system check\n');
report(Number(process.versions.node.split('.')[0]) >= 24, `Node ${process.version} (24+ required)`);
console.log(`INFO ${Math.round(os.totalmem() / 1073741824)} GB RAM, ${os.availableParallelism()} logical CPU cores available`);
report(existsSync(fileURLToPath(new URL('../node_modules/express/package.json', import.meta.url))), 'npm dependencies installed (otherwise run npm install)');
let config;
try { config = readConfig(); report(true, `Configuration loaded: ${config.profile} profile`); }
catch (error) { report(false, error.message); process.exit(1); }
if (config.profile === 'cloud') {
  const ai = await createAI(config);
  const health = await ai.health();
  report(health.connected && health.chatReady, `Groq model: ${config.chatModel}`);
  console.log('INFO Cloud embeddings run inside Qdrant. No local Ollama or Docker is needed.');
} else {
  try {
    const response = await fetch(`${config.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { models } = await response.json();
    const names = models.map(model => model.name);
    report(true, `Ollama is running at ${config.ollamaUrl}`);
    for (const model of [config.chatModel, config.embedModel]) {
      const found = names.includes(model) || (!model.includes(':') && names.includes(`${model}:latest`));
      report(found, `${model}${found ? ' is installed' : ` is missing; use ollama pull ${model} or change backend/.env`}`);
    }
    console.log(`INFO Installed models: ${names.join(', ')}`);
  } catch { report(false, `Cannot reach Ollama at ${config.ollamaUrl}. Open Ollama or run ollama serve in another terminal.`); }
  const docker = checkDockerCompose();
  report(docker.ok, docker.message);
  console.log(`INFO Ollama inference configured for ${config.numGpu === 0 ? 'CPU' : 'GPU offload'}.`);
}
for (const check of await checkServices(config)) {
  if (check.optional && !check.ready) console.log('INFO Redis is unavailable; hosted answers will run without caching.');
  else report(check.ready, `${check.name}: ${check.ready ? 'reachable' : 'unavailable; check the service URL and connection settings'}`);
}
let foundAPI = false;
for (const base of new Set([`http://127.0.0.1:${config.port}`, 'http://localhost:3000'])) {
  try {
    const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(5000) });
    const health = await response.json();
    if (!health.services || !['ready', 'degraded'].includes(health.status)) continue;
    report(health.status === 'ready', `Running API at ${base}: ${health.status}`); foundAPI = true; break;
  } catch { /* Try the other supported application entry point. */ }
}
if (!foundAPI) console.log('INFO Application not started yet. Run npm.cmd run up (Docker, port 3000) or npm.cmd run dev (development, port 5173).');
console.log(`\n${failed ? 'Resolve the FIX items above.' : 'All required tool, database, and model checks passed.'}\n`);
if (failed) process.exitCode = 1;
