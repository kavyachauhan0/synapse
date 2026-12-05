import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const envPath = path.join(root, 'backend', '.env');
await mkdir(path.join(root, 'data', 'uploads'), { recursive: true });
if (existsSync(envPath)) {
  const previous = await readFile(envPath, 'utf8');
  let updated = previous.replace(/^STORAGE_MODE=.*$/m, 'STORAGE_MODE=services');
  if (!/^STORAGE_MODE=/m.test(updated)) updated += '\nSTORAGE_MODE=services\n';
  if (!/^OLLAMA_NUM_GPU=/m.test(updated)) updated += '\nOLLAMA_NUM_GPU=0\n';
  if (updated !== previous) await writeFile(envPath, updated);
  console.log('Configured the required MongoDB / Redis / Qdrant stack. Existing secrets and model names were preserved.');
}
else {
  let model = 'llama3.2:latest';
  try {
    const response = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(3000) });
    const { models = [] } = await response.json();
    const names = models.map(item => item.name);
    model = ['llama3.2:latest', 'llama3.2:3b', 'llama3.2:1b'].find(item => names.includes(item)) || model;
  } catch { console.log('Ollama is not running yet. Keeping llama3.2:latest as the default; adjust CHAT_MODEL if needed.'); }
  let template = await readFile(path.join(root, 'backend', '.env.example'), 'utf8');
  template = template.replace(/^JWT_SECRET=$/m, `JWT_SECRET=${randomBytes(48).toString('hex')}`).replace(/^CHAT_MODEL=.*$/m, `CHAT_MODEL=${model}`);
  await writeFile(envPath, template, { flag: 'wx' });
  console.log(`Created backend/.env with a random secret. Chat model: ${model}`);
}
console.log('Setup complete. Start the services configured in backend/.env and Ollama for local inference, then run npm run doctor and npm run dev.');
