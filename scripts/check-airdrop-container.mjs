// Tests only the already-built image, with no network, credentials or real wallets.
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const image = process.argv[2] || 'enigma-airdrop:readiness';
const volume = `enigma-runtime-check-${randomUUID()}`;
const checks = fileURLToPath(new URL('../tests/container', import.meta.url));
function docker(args) {
  const result = spawnSync('docker', args, {encoding: 'utf8', timeout: 120000});
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  if (result.error || result.status !== 0)
    throw Error('Container verification failed. Inspect the output before deploying.');
}
docker(['volume', 'create', volume]);
try {
  const options = ['run', '--rm', '--network', 'none', '--mount', `type=volume,source=${volume},target=/data`];
  docker([...options, '--mount', `type=bind,source=${checks},target=/checks,readonly`,
    image, 'node', '--test', '/checks/airdrop-runtime.test.mjs']);
  docker([...options, image, 'node', '--input-type=module', '-e',
    'import assert from "node:assert/strict"; import {readFile} from "node:fs/promises"; assert.equal(await readFile("/data/runtime-check","utf8"),"persists across restart"); process.stdout.write("Volume survives container restart.\\n");']);
} finally {
  docker(['volume', 'rm', volume]);
}
