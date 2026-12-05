import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

// A terminal opened before Docker installation may still have the old PATH.
// Resolve the installed executable without changing the user's system settings.
export function dockerCommand(env = process.env) {
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
  const executable = process.platform === 'win32' ? 'docker.exe' : 'docker';
  const candidates = (env[pathKey] || '').split(path.delimiter).filter(Boolean)
    .map(directory => path.join(directory.replace(/^"|"$/g, ''), executable));
  if (process.platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(
      path.join(localAppData, 'Programs', 'DockerDesktop', 'resources', 'bin', 'docker.exe'),
      path.join(env.ProgramFiles || 'C:\\Program Files', 'Docker', 'Docker', 'resources', 'bin', 'docker.exe'),
    );
  }
  return candidates.find(candidate => existsSync(candidate)) || null;
}

export function dockerEnvironment(command, env = process.env) {
  const result = { ...env };
  const pathKey = Object.keys(result).find(key => key.toLowerCase() === 'path') || 'PATH';
  result[pathKey] = `${path.dirname(command)}${path.delimiter}${result[pathKey] || ''}`;
  return result;
}

export function checkDockerCompose() {
  const command = dockerCommand();
  if (!command) return { ok: false, message: 'Docker command not found. Install/open Docker Desktop, then open a new PowerShell window.' };
  const result = spawnSync(command, ['compose', 'version'], {
    encoding: 'utf8', windowsHide: true, timeout: 15000, env: dockerEnvironment(command),
  });
  if (result.status === 0) return { ok: true, message: result.stdout.trim() || 'Docker Compose is available', command };
  const detail = (result.stderr || result.stdout || '').trim().replace(/\s+/g, ' ').slice(0, 350);
  const code = result.error?.code;
  return { ok: false, command, message: `Docker is installed, but Compose could not run${code ? ` (${code})` : ''}.${detail ? ` ${detail}` : ''}${code === 'EACCES' || code === 'EPERM' ? ' Run this check in a regular PowerShell window outside the restricted task environment.' : ''}` };
}
