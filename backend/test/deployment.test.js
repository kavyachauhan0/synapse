import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('Vercel npm commands remove unsupported cache-dir and preserve valid cache settings', async () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const dir = await mkdtemp(path.join(root, '.synapse-vercel-'));
  try {
    const cli = path.join(dir, 'npm-cli.mjs');
    await writeFile(cli, `console.log(JSON.stringify({ args: process.argv.slice(2), badCache: Object.keys(process.env).some(key => key.toLowerCase() === 'npm_config_cache_dir'), cache: process.env.NPM_CONFIG_CACHE }));`);
    for (const mode of ['install', 'build']) {
      const result = spawnSync(process.execPath, [path.join(root, 'scripts/vercel-npm.mjs'), mode], {
        env: { ...process.env, npm_execpath: cli, NPM_CONFIG_CACHE_DIR: 'unsupported-setting', NPM_CONFIG_CACHE: 'supported-cache' },
        encoding: 'utf8', windowsHide: true, timeout: 10000,
      });
      assert.equal(result.status, 0, result.stderr || result.error?.message);
      const output = JSON.parse(result.stdout);
      assert.equal(output.badCache, false); assert.equal(output.cache, 'supported-cache');
      if (mode === 'install') {
        assert.equal(output.args[0], 'ci');
        assert.ok(output.args.includes('--include=optional'));
        assert.ok(output.args.includes('--include=dev'));
      } else assert.deepEqual(output.args, ['run', 'build', '--workspace=frontend']);
    }
  } finally {
    assert.equal(path.dirname(path.resolve(dir)), path.resolve(root));
    assert.ok(path.basename(dir).startsWith('.synapse-vercel-'));
    await rm(dir, { recursive: true, force: true });
  }
});
