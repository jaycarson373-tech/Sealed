// Wallets such as Phantom may add instructions before signing: Lighthouse
// assertions (they only check state and revert on mismatch) and compute-budget
// settings. Accept only those additions. Every instruction the user reviewed
// must be unchanged and in order, with the same fee payer, signers and lifetime.
import { getCompiledTransactionMessageDecoder } from "@solana/kit";
import { LIGHTHOUSE } from "./constants.mjs";

const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";
const WALLET_ADDED_PROGRAMS = new Set([COMPUTE_BUDGET, LIGHTHOUSE]);
export const MAX_COMPUTE_UNITS = 1_400_000;
// Room for wallet-added Lighthouse checks and small simulation drift.
const WALLET_CHECK_HEADROOM_UNITS = 100_000;
const MICRO_LAMPORTS_PER_LAMPORT = 1_000_000n;
// Highest priority fee a wallet may add on top of the reviewed cost: 0.005 SOL.
// The wallet shows this fee to the user before signing.
export const MAX_WALLET_PRIORITY_FEE_LAMPORTS = 5_000_000n;

// Wallets price priority fees per requested compute unit. Requesting the
// 1.4M maximum for a 20k-unit action made Phantom's fee about 70 times larger.
// Without a simulation figure, the maximum is requested.
export function computeLimitFor(unitsConsumed) {
  const used = Number(unitsConsumed);
  if (!Number.isFinite(used) || used <= 0) return MAX_COMPUTE_UNITS;
  return Math.min(MAX_COMPUTE_UNITS, Math.ceil(used * 1.2) + WALLET_CHECK_HEADROOM_UNITS);
}
const REFUSED = "The wallet changed the reviewed action. Nothing was submitted.";
const decoder = getCompiledTransactionMessageDecoder();

function readMessage(messageBytes, tables) {
  const m = decoder.decode(messageBytes);
  const writable = [];
  const readonly = [];
  for (const lookup of m.addressTableLookups ?? []) {
    const table = tables[lookup.lookupTableAddress];
    if (!table) throw Error(`${REFUSED} The wallet added an unknown address table.`);
    writable.push(...lookup.writableIndexes.map((i) => table[i]));
    readonly.push(...lookup.readonlyIndexes.map((i) => table[i]));
  }
  const keys = [...m.staticAccounts, ...writable, ...readonly];
  return {
    signers: m.staticAccounts.slice(0, m.header.numSignerAccounts),
    lifetime: m.lifetimeToken,
    instructions: m.instructions.map((ix) => ({
      program: keys[ix.programAddressIndex],
      accounts: (ix.accountIndices ?? []).map((i) => keys[i]),
      data: ix.data ?? new Uint8Array(),
    })),
  };
}

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const sameInstruction = (a, b) =>
  a.program === b.program && same(a.accounts, b.accounts) && same(a.data, b.data);

function priorityFee(instructions) {
  let limit = BigInt(MAX_COMPUTE_UNITS);
  let price = 0n;
  for (const { program, data } of instructions) {
    if (program !== COMPUTE_BUDGET) continue;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (data[0] === 2 && data.length === 5) limit = BigInt(view.getUint32(1, true));
    else if (data[0] === 3 && data.length === 9) price = view.getBigUint64(1, true);
    else if (data[0] !== 1 && data[0] !== 4)
      throw Error(`${REFUSED} The wallet added an unrecognized compute setting.`);
  }
  return (price * limit + MICRO_LAMPORTS_PER_LAMPORT - 1n) / MICRO_LAMPORTS_PER_LAMPORT;
}

export function assertWalletEditsAllowed(reviewedBytes, signedBytes, tables) {
  const reviewed = readMessage(reviewedBytes, tables);
  const signed = readMessage(signedBytes, tables);
  if (!same(reviewed.signers, signed.signers) || reviewed.lifetime !== signed.lifetime)
    throw Error(`${REFUSED} The wallet changed the signers or the transaction lifetime.`);
  const core = (list) => list.filter((ix) => !WALLET_ADDED_PROGRAMS.has(ix.program));
  const before = core(reviewed.instructions);
  const after = core(signed.instructions);
  if (before.length !== after.length || !before.every((ix, i) => sameInstruction(ix, after[i])))
    throw Error(`${REFUSED} The wallet changed a reviewed instruction.`);
  const added = priorityFee(signed.instructions) - priorityFee(reviewed.instructions);
  if (added > MAX_WALLET_PRIORITY_FEE_LAMPORTS)
    throw Error(`${REFUSED} The wallet added a priority fee above 0.005 SOL.`);
}
