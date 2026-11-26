import test from 'node:test';
import assert from 'node:assert/strict';
import {stat, writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';

const GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const TIMEOUT_MS = 15000;
const NO_SIGNER = '/data/no-signer-supplied.json';

function startWorker(endpoint, enabled = 'false') {
  const child = spawn(process.execPath, ['scripts/start-airdrop.mjs'], {
    cwd: '/app',
    env: {
      ...process.env,
      SOLANA_RPC_URL: endpoint,
      ENIGMA_WRITES_ENABLED: enabled,
      ENIGMA_AIRDROP_ENABLED: enabled,
      ENIGMA_AIRDROP_KEYPAIR_PATH: NO_SIGNER,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  const done = once(child, 'exit').then(([code]) => ({code, output}));
  return {child, done};
}

test('mounted journal directory is private and writable by the unprivileged worker', async () => {
  assert.equal(process.getuid(), 1000);
  assert.equal(process.getgid(), 1000);
  const directory = await stat('/data');
  assert.equal(directory.uid, 1000);
  assert.equal(directory.mode & 0o777, 0o700);
  await writeFile('/data/runtime-check', 'persists across restart', {mode: 0o600});
});

test('actual launcher locks out a second worker and releases its lock after disabled exit', {timeout: TIMEOUT_MS}, async (t) => {
  let releaseRequest;
  let markRequested;
  const requested = new Promise((resolve) => { markRequested = resolve; });
  const calls = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    calls.push(JSON.parse(body).method);
    const reply = () => {
      response.writeHead(200, {'content-type': 'application/json'});
      response.end(JSON.stringify({jsonrpc: '2.0', id: 1, result: GENESIS}));
    };
    if (calls.length === 1) {
      releaseRequest = reply;
      markRequested();
      return;
    }
    reply();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  const first = startWorker(endpoint);
  t.after(() => first.child.kill());
  await requested;
  const second = await startWorker(endpoint).done;
  assert.equal(second.code, 1);
  assert.deepEqual(calls, ['getGenesisHash'], 'contender must not reach worker code');
  releaseRequest();
  const disabled = await first.done;
  assert.equal(disabled.code, 1);
  assert.match(disabled.output, /Delivery is disabled/);
  assert.doesNotMatch(disabled.output, /ENOENT|Invalid dedicated delivery signer/);
  const third = await startWorker(endpoint).done;
  assert.equal(third.code, 1);
  assert.match(third.output, /Delivery is disabled/);
  assert.deepEqual(calls, ['getGenesisHash', 'getGenesisHash']);

  const unaccepted = await startWorker(endpoint, 'true').done;
  assert.equal(unaccepted.code, 1);
  assert.match(unaccepted.output, /Reviewed deployed code and funded acceptance are required/);
  assert.doesNotMatch(unaccepted.output, /ENOENT|Invalid dedicated delivery signer/);
  assert.deepEqual(calls, ['getGenesisHash', 'getGenesisHash', 'getGenesisHash']);
});
