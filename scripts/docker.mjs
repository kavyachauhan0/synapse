import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dockerCommand, dockerEnvironment } from './docker-cli.mjs';

const command = dockerCommand();
if (!command) {
  console.error('Docker command not found. Open Docker Desktop and a new PowerShell window. See README.md for installation steps.');
  process.exit(1);
}
const child = spawn(command, ['compose', ...process.argv.slice(2)], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  stdio: 'inherit', windowsHide: true, env: dockerEnvironment(command),
});
child.on('error', error => { console.error(`Could not run Docker Compose (${error.code}): ${error.message}`); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
