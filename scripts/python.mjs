// npm convenience commands only; all application and evaluation logic is Python.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
const venv = path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
export const python = process.env.SYNAPSE_PYTHON || (existsSync(venv) ? venv : process.platform === 'win32' ? 'python' : 'python3');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const child = spawn(python, process.argv.slice(2), { cwd: root, env: process.env, stdio: 'inherit', windowsHide: true });
  child.on('error', () => { console.error('Python could not start. Install Python 3.13 and create .venv; see README.md.'); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 1; });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
}
