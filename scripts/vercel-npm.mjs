import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

const commands = {
  install: ['ci', '--include=dev', '--include=optional', '--no-fund'],
  build: ['run', 'build', '--workspace=frontend'],
};
const args = commands[process.argv[2]];
if (!args) throw new Error('Usage: node scripts/vercel-npm.mjs install|build');

// Some build environments export cache-dir, which is not an npm setting.
// Keep the supported npm_config_cache and all other deployment values intact.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'npm_config_cache_dir'));
const searchDirs = [path.dirname(process.execPath), ...(process.env.PATH || '').split(path.delimiter)];
const candidates = [process.env.npm_execpath, ...searchDirs.flatMap(dir => [
  path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ...(process.platform === 'win32' ? [] : [path.join(dir, 'npm')]),
])].filter(Boolean);
const npmCli = candidates.find(candidate => existsSync(candidate) && /\.(?:c?js|mjs)$/.test(realpathSync(candidate)));
if (!npmCli) throw new Error('Cannot locate the npm CLI supplied with Node.js.');

// Invoke npm through Node, avoiding platform-specific shell quoting.
const child = spawn(process.execPath, [realpathSync(npmCli), ...args], { env, stdio: 'inherit', windowsHide: true });
child.on('error', error => { console.error('Cannot start npm:', error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
