import {
  getTransactionDecoder,
  getCompiledTransactionMessageDecoder,
} from "@solana/kit";
import { bytes64 } from "./protocol.mjs";
import { PROGRAM, PUMP, ATA, SYSTEM, LOOKUP_TABLE, LIGHTHOUSE } from "./constants.mjs";
const allowed = new Set([
  "getLatestBlockhash",
  "getBlockHeight",
  "getBalance",
  "getAccountInfo",
  "getMultipleAccounts",
  "getSignatureStatuses",
  "getMinimumBalanceForRentExemption",
  "getFeeForMessage",
  "simulateTransaction",
  "sendTransaction",
]);
export async function validateRequest(input, state) {
  if (!allowed.has(input.method) || !Array.isArray(input.params))
    throw Error("Unsupported request");
  if (!["sendTransaction", "simulateTransaction"].includes(input.method))
    return;
  if (!state.verified || state.stale || !state.writesEnabled)
    throw Error("Wallet actions are paused");
  const wire = bytes64(input.params[0]);
  if (wire.length > 1232) throw Error("Transaction too large");
  const tx = getTransactionDecoder().decode(wire),
    m = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  const keys = [...m.staticAccounts],
    writable = [],
    readonly = [];
  for (const l of m.addressTableLookups || []) {
    if (l.lookupTableAddress !== LOOKUP_TABLE)
      throw Error("Unapproved address table");
    for (const i of l.writableIndexes || l.writableIndices || [])
      writable.push(state.lookupTable.addresses[i]);
    for (const i of l.readonlyIndexes || l.readonlyIndices || [])
      readonly.push(state.lookupTable.addresses[i]);
  }
  keys.push(...writable, ...readonly);
  if(state.acceptance&&!state.acceptance.wallets.includes(keys[0]))throw Error('Wallet outside local acceptance');
  let core = false;
  for (const ix of m.instructions) {
    const p = keys[ix.programAddressIndex];
    if(state.acceptance&&p===PUMP)throw Error('Trading is outside local acceptance');
    if (
      ![
        PROGRAM,
        PUMP,
        ATA,
        SYSTEM,
        "ComputeBudget111111111111111111111111111111",
        LIGHTHOUSE,
      ].includes(p)
    )
      throw Error("Unsupported transaction program");
    if ([PROGRAM, PUMP].includes(p)) core = true;
  }
  if (!core) throw Error("Not an Enigma action");
  if (
    input.method === "sendTransaction" &&
    Object.values(tx.signatures).some((v) => !v)
  )
    throw Error("Missing transaction signature");
}
