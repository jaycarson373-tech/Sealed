import test from "node:test";
import assert from "node:assert/strict";
import * as k from "@solana/kit";
import { assertWalletEditsAllowed } from "../lib/wallet-edits.mjs";

const COMPUTE_BUDGET = k.address("ComputeBudget111111111111111111111111111111");
const LIGHTHOUSE = k.address("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95");
const SYSTEM = k.address("11111111111111111111111111111111");

const payer = await k.generateKeyPairSigner();
const mint = await k.generateKeyPairSigner();
const tableAddress = (await k.generateKeyPairSigner()).address;
const tableEntry = (await k.generateKeyPairSigner()).address;
const tables = { [tableAddress]: [tableEntry] };

const computeLimit = { programAddress: COMPUTE_BUDGET, accounts: [], data: new Uint8Array([2, 192, 92, 21, 0]) };
const reviewedIx = {
  programAddress: SYSTEM,
  accounts: [
    { address: payer.address, role: k.AccountRole.WRITABLE_SIGNER },
    { address: mint.address, role: k.AccountRole.WRITABLE_SIGNER },
    { address: tableEntry, role: k.AccountRole.WRITABLE },
  ],
  data: new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]),
};
function price(microLamports) {
  const data = new Uint8Array(9);
  data[0] = 3;
  new DataView(data.buffer).setBigUint64(1, microLamports, true);
  return { programAddress: COMPUTE_BUDGET, accounts: [], data };
}
const lighthouse = {
  programAddress: LIGHTHOUSE,
  accounts: [{ address: payer.address, role: k.AccountRole.READONLY }],
  data: new Uint8Array([4, 1, 2, 3]),
};

function compile(instructions, feePayer = payer) {
  let m = k.createTransactionMessage({ version: 0 });
  m = k.setTransactionMessageFeePayerSigner(feePayer, m);
  m = k.setTransactionMessageLifetimeUsingBlockhash(
    { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1n },
    m,
  );
  m = k.appendTransactionMessageInstructions(instructions, m);
  m = k.compressTransactionMessageUsingAddressLookupTables(m, tables);
  return k.compileTransaction(m);
}
const reviewed = compile([computeLimit, reviewedIx]);

test("Lighthouse assertions and a bounded priority fee added by the wallet are accepted", () => {
  const edited = compile([computeLimit, price(500_000n), reviewedIx, lighthouse]);
  assert.doesNotThrow(() => assertWalletEditsAllowed(reviewed.messageBytes, edited.messageBytes, tables));
});

test("a changed reviewed instruction, an added transfer or a large priority fee is refused", () => {
  const changed = { ...reviewedIx, data: new Uint8Array([2, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0]) };
  const transfer = { ...reviewedIx };
  const cases = [
    compile([computeLimit, changed]),
    compile([computeLimit, reviewedIx, transfer]),
    compile([computeLimit, price(10_000_000n), reviewedIx]),
  ];
  for (const edited of cases)
    assert.throws(
      () => assertWalletEditsAllowed(reviewed.messageBytes, edited.messageBytes, tables),
      /Nothing was submitted/,
    );
});

test("a wallet edit to a launch is re-signed by the one-time mint key", async () => {
  const edited = compile([computeLimit, reviewedIx, lighthouse]);
  const stale = await k.partiallySignTransaction([mint.keyPair], reviewed);
  const walletSigned = await k.partiallySignTransaction([payer.keyPair], {
    ...edited,
    signatures: { ...edited.signatures, [mint.address]: stale.signatures[mint.address] },
  });
  const fixed = await k.partiallySignTransaction([mint.keyPair], walletSigned);
  assert.ok(k.isFullySignedTransaction(fixed));
  const key = await k.getPublicKeyFromAddress(mint.address);
  assert.ok(await k.verifySignature(key, fixed.signatures[mint.address], fixed.messageBytes));
});

test("the server send policy forwards Phantom's Lighthouse checks and still refuses unknown programs", async () => {
  const { validateRequest } = await import("../lib/rpc-policy.mjs");
  const { PROGRAM } = await import("../lib/constants.mjs");
  const state = { verified: true, stale: false, writesEnabled: true, lookupTable: { addresses: [] } };
  const enigma = { programAddress: k.address(PROGRAM), accounts: [{ address: payer.address, role: k.AccountRole.WRITABLE_SIGNER }], data: new Uint8Array([1]) };
  async function wire(instructions) {
    let m = k.createTransactionMessage({ version: 0 });
    m = k.setTransactionMessageFeePayerSigner(payer, m);
    m = k.setTransactionMessageLifetimeUsingBlockhash({ blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1n }, m);
    m = k.appendTransactionMessageInstructions(instructions, m);
    const signed = await k.partiallySignTransaction([payer.keyPair], k.compileTransaction(m));
    return { method: "sendTransaction", params: [k.getBase64EncodedWireTransaction(signed), { encoding: "base64" }] };
  }
  await validateRequest(await wire([computeLimit, price(500_000n), lighthouse, enigma, lighthouse]), state);
  const unknown = { programAddress: (await k.generateKeyPairSigner()).address, accounts: [], data: new Uint8Array([1]) };
  await assert.rejects(validateRequest(await wire([computeLimit, enigma, unknown]), state), /Unsupported transaction program/);
});

test("the requested compute fits the simulation, so a wallet's per-unit fee stays small", async () => {
  const { computeLimitFor, MAX_COMPUTE_UNITS } = await import("../lib/wallet-edits.mjs");
  assert.equal(computeLimitFor(20_137), 124_165);
  assert.equal(computeLimitFor(2_000_000), MAX_COMPUTE_UNITS);
  assert.equal(computeLimitFor(undefined), MAX_COMPUTE_UNITS);
  // Phantom's observed 375,000 micro-lamports per unit on a create now costs about 0.00005 SOL.
  assert.ok((375_000n * BigInt(computeLimitFor(20_137))) / 1_000_000n < 50_000n);
});
