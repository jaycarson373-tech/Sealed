// STEP on chain. Every window is an offering in the launch program (programs/enigma):
// deposits go to the offering's program-owned vault, the program enforces the window and the
// per-wallet cap, and the pump.fun create + pooled buy, token delivery and failed-launch refunds
// are program instructions. The operator wallet (STEP_OPERATOR_PRIVATE_KEY, server only) files
// each offering, so STEP is the pump.fun creator of every coin, and pays for settlement. It
// never holds deposits.
import { createPublicKey, verify as verifySignature } from "node:crypto";
import bs58 from "bs58";
import legacy from "../pump-legacy.cjs";
import { settings, validateDraft, phase } from "./core.mjs";
import * as store from "./store.mjs";
import { PROGRAM, LOOKUP_TABLE, PUMP, PUMP_GLOBAL, LIGHTHOUSE, SYSTEM } from "../constants.mjs";
import { fileIx, commitIx, claimIx, launchIx, refundIx, decodeConfig, decodeOffering, decodePosition, positionAddress, configAddress } from "../protocol.mjs";
import { readiness, rpc } from "../server.mjs";

const { web3 } = legacy;
const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";

export const connection = () => new web3.Connection(process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", "confirmed");

let cachedOperator;
/** The operator keypair. Parsed once, then removed from the process environment. */
export function operator() {
  if (cachedOperator) return cachedOperator;
  const v = process.env.STEP_OPERATOR_PRIVATE_KEY?.trim();
  if (!v) throw Error("STEP is not configured yet.");
  let bytes;
  try { bytes = v.startsWith("[") ? Uint8Array.from(JSON.parse(v)) : bs58.decode(v); } catch { throw Error("STEP operator key is invalid."); }
  if (bytes.length !== 64) throw Error("STEP operator key is invalid.");
  cachedOperator = web3.Keypair.fromSecretKey(bytes);
  delete process.env.STEP_OPERATOR_PRIVATE_KEY;
  return cachedOperator;
}
export const operatorAddress = () => operator().publicKey.toBase58();

const toIx = (i) => new web3.TransactionInstruction({
  programId: new web3.PublicKey(i.programAddress),
  keys: i.accounts.map((a) => ({ pubkey: new web3.PublicKey(a.address), isSigner: !!(a.role & 2), isWritable: !!(a.role & 1) })),
  data: Buffer.from(i.data),
});
const budgetIxs = (units, price) => [
  web3.ComputeBudgetProgram.setComputeUnitLimit({ units }),
  ...(price > 0 ? [web3.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price })] : []),
];
const book = async (address) => {
  const a = (await rpc("getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }])).value;
  if (!a) throw Error("Window not found.");
  return decodeOffering(a, address);
};
async function position(offering, wallet) {
  const key = await positionAddress(offering, wallet);
  const a = (await rpc("getAccountInfo", [key, { encoding: "base64", commitment: "confirmed" }])).value;
  return a ? decodePosition(a, offering, wallet) : null;
}
/** Every open position of an offering, read from the program. */
export async function positions(offering) {
  const rows = await rpc("getProgramAccounts", [PROGRAM, { encoding: "base64", commitment: "confirmed", filters: [{ dataSize: 105 }, { memcmp: { offset: 8, bytes: offering } }] }]);
  const out = [];
  for (const r of rows) {
    const wallet = bs58.encode(Buffer.from(r.account.data[0], "base64").subarray(40, 72));
    try { out.push({ wallet, ...(await decodePosition(r.account, offering, wallet)) }); } catch { /* not a position of this offering */ }
  }
  return out;
}
async function live() {
  const state = await readiness();
  if (!state.verified || state.stale) throw Error(state.reason || "The launch program could not be verified. Nothing was charged.");
  return state;
}
function pumpGlobal(info) {
  const g = legacy.pump.PUMP_SDK.decodeGlobal({ ...info, data: info.data });
  return { feeRecipient: g.feeRecipient.toBase58(), buybackFeeRecipients: g.buybackFeeRecipients.map((k) => k.toBase58()) };
}

// ---------------------------------------------------------------- wallet transactions

/** Unsigned transaction for the connected wallet: compute budget plus the given instructions. */
async function walletTx(wallet, ixs) {
  const c = connection(), payerKey = new web3.PublicKey(wallet);
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
  const msg = new web3.TransactionMessage({ payerKey, recentBlockhash: blockhash, instructions: [...budgetIxs(200_000, 50_000), ...ixs] }).compileToLegacyMessage();
  const tx = new web3.VersionedTransaction(msg);
  const sim = await c.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed" });
  if (sim.value.err) {
    const logs = (sim.value.logs || []).join(" ");
    if (/insufficient lamports|InsufficientFunds|AccountNotFound/i.test(logs + JSON.stringify(sim.value.err))) throw Error("Your wallet can't cover this payment plus network fees.");
    throw Error("This transaction would fail on chain. Nothing was charged.");
  }
  return { wire: Buffer.from(tx.serialize()).toString("base64"), lastValidBlockHeight };
}

/**
 * Checks a wallet-signed wire against the instructions the server prepared: same fee payer,
 * valid wallet signature, no address lookups, and nothing but the expected instructions plus
 * compute-budget settings and wallet safety assertions (Lighthouse). Returns the transaction.
 */
export function checkSigned(wire, wallet, expected) {
  let tx;
  try { tx = web3.VersionedTransaction.deserialize(Buffer.from(String(wire), "base64")); } catch { throw Error("The wallet signature does not match this review."); }
  const m = tx.message, keys = m.staticAccountKeys.map((k) => k.toBase58());
  if (keys[0] !== wallet || (m.addressTableLookups?.length || 0) > 0) throw Error("The transaction was changed after review.");
  if (!signedBy(m.serialize(), tx.signatures[0], wallet)) throw Error("The wallet signature does not match this review.");
  const op = operatorAddress();
  const seen = m.compiledInstructions.map((ix) => ({
    program: keys[ix.programIdIndex],
    accounts: ix.accountKeyIndexes.map((i) => ({ address: keys[i], signer: m.isAccountSigner(i), writable: m.isAccountWritable(i) })),
    data: Buffer.from(ix.data).toString("hex"),
  }));
  const extra = seen.filter((ix) => ix.program === COMPUTE_BUDGET || ix.program === LIGHTHOUSE);
  if (extra.some((ix) => ix.accounts.some((a) => a.address === op))) throw Error("The transaction was changed after review.");
  const core = seen.filter((ix) => ix.program !== COMPUTE_BUDGET && ix.program !== LIGHTHOUSE);
  const want = expected.map((ix) => ({ program: ix.programId.toBase58(), accounts: ix.keys.map((k) => ({ address: k.pubkey.toBase58(), signer: k.isSigner, writable: k.isWritable })), data: ix.data.toString("hex") }));
  // Signer/writable flags are per message, so an account may carry more privilege than one
  // instruction needs; it may never carry less.
  const same = (a, b) => a.program === b.program && a.data === b.data && a.accounts.length === b.accounts.length && a.accounts.every((x, i) => x.address === b.accounts[i].address && (x.signer || !b.accounts[i].signer) && (x.writable || !b.accounts[i].writable));
  if (core.length !== want.length || !core.every((ix, i) => same(ix, want[i]))) throw Error("The transaction was changed after review.");
  const signers = new Set(expected.flatMap((ix) => ix.keys.filter((k) => k.isSigner).map((k) => k.pubkey.toBase58())));
  if (m.header.numRequiredSignatures !== signers.size || !keys.slice(0, signers.size).every((k) => signers.has(k))) throw Error("The transaction was changed after review.");
  return tx;
}

function signedBy(message, signature, wallet) {
  const x = Buffer.from(new web3.PublicKey(wallet).toBytes()).toString("base64url");
  try { return verifySignature(null, Buffer.from(message), createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x }, format: "jwk" }), Buffer.from(signature)); } catch { return false; }
}

async function sendSigned(tx) {
  const c = connection(), raw = Buffer.from(tx.serialize());
  const signature = bs58.encode(tx.signatures[0]);
  const sim = await c.simulateTransaction(tx, { sigVerify: true, commitment: "confirmed" });
  if (sim.value.err) throw Error("This transaction would fail on chain. Nothing was charged.");
  await c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 3 });
  const st = await confirm(signature, raw);
  if (st.status !== "ok") throw Error(st.status === "failed" ? "The payment failed on chain. Nothing was charged beyond network fees." : "The payment did not confirm in time. Check your wallet before trying again.");
  return signature;
}

/** Waits for a signature, rebroadcasting the same bytes, for up to `maxMs`. */
async function confirm(signature, raw, maxMs = 45_000) {
  const c = connection(), until = Date.now() + maxMs;
  for (;;) {
    const s = (await c.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0];
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return { status: s.err ? "failed" : "ok", err: s.err };
    if (Date.now() > until) return { status: "pending" };
    if (raw) await c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// ---------------------------------------------------------------- windows

/**
 * Launch fee to the operator plus the operator-signed `file` instruction. `nextId` pins the
 * offering number the wallet reviewed; the program rejects it if another window took it first.
 */
const creationIxs = async (wallet, draft, cfg, nextId) => {
  const state = await live();
  if (!state.writesEnabled) throw Error(state.reason || "Launches open when the site goes live.");
  if (!state.filingEnabled) throw Error("New launch windows are paused.");
  const terms = validateDraft(draft), op = operator().publicKey;
  let config;
  if (nextId === undefined) {
    const a = (await rpc("getAccountInfo", [await configAddress(), { encoding: "base64", commitment: "confirmed" }])).value;
    config = await decodeConfig(a);
  } else {
    if (!/^\d{1,12}$/.test(String(nextId))) throw Error("The transaction was changed after review.");
    config = { ...state.config, nextId: String(nextId) };
  }
  const filed = await fileIx(op.toBase58(), config, { name: terms.name, symbol: terms.symbol, uri: terms.uri, duration: terms.minutes * 60, capBps: terms.capBps, creatorFeeBps: 0 });
  return {
    terms,
    nextId: String(config.nextId),
    offering: filed.offering,
    ixs: [web3.SystemProgram.transfer({ fromPubkey: new web3.PublicKey(wallet), toPubkey: op, lamports: Number(cfg.launchFee) }), toIx(filed.ix)],
  };
};

/** The creator pays the launch fee and the operator files the offering, in one transaction. */
export async function prepareCreate(wallet, draft) {
  const cfg = settings(), p = await creationIxs(wallet, draft, cfg);
  const c = connection(), payerKey = new web3.PublicKey(wallet);
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
  const tx = new web3.VersionedTransaction(new web3.TransactionMessage({ payerKey, recentBlockhash: blockhash, instructions: [...budgetIxs(200_000, 50_000), ...p.ixs] }).compileToLegacyMessage());
  const sim = await c.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed" });
  if (sim.value.err) {
    if ((await c.getBalance(operator().publicKey)) < 40_000_000) throw Error("STEP is out of launch funds right now. Try again shortly.");
    throw Error("Your wallet can't cover this payment plus network fees.");
  }
  return { offering: p.offering, nextId: p.nextId, wire: Buffer.from(tx.serialize()).toString("base64"), lastValidBlockHeight };
}

export async function create(wallet, draft, wire, nextId) {
  const cfg = settings(), p = await creationIxs(wallet, draft, cfg, nextId);
  const tx = checkSigned(wire, wallet, p.ixs);
  tx.sign([operator()]);
  const signature = await sendSigned(tx);
  return record(p.offering, { creator: wallet, feeSignature: signature, minutes: p.terms.minutes });
}

/** Store record for an operator-filed offering, created from chain state (idempotent). */
async function record(offering, extra = {}) {
  const existing = await store.get(`window:${offering}`);
  if (existing) return existing;
  const o = await book(offering);
  if (o.creator !== operatorAddress()) throw Error("Window not found.");
  const w = { id: offering, offering, name: o.name, symbol: o.symbol, uri: o.uri, capBps: o.capBps, opensAt: o.createdAt * 1000, closesAt: o.closesAt * 1000, status: "open", createdAt: Date.now(), delivered: {}, refunded: {}, ...extra };
  await store.set(`window:${offering}`, w);
  return w;
}

/** Imports operator-filed offerings that are on chain but missing from the store (lost response, restart). */
export async function sync() {
  const state = await live();
  const known = new Set(await store.ids());
  const c = await import("../protocol.mjs");
  const next = Number(state.config.nextId);
  for (let id = next - 1, seen = 0; id >= 0 && seen < 20; id--, seen++) {
    const address = await c.offeringAddress(id);
    if (known.has(address)) break;
    try { await record(address); } catch { /* another creator's offering */ }
  }
}

export async function prepareDeposit(wallet, id, lamports) {
  const p = await depositIxs(wallet, id, lamports);
  return walletTx(wallet, p.ixs);
}

export async function deposit(wallet, id, lamports, wire) {
  const p = await depositIxs(wallet, id, lamports);
  return sendSigned(checkSigned(wire, wallet, p.ixs));
}

async function depositIxs(wallet, id, lamports) {
  const state = await live(), cfg = settings();
  if (!state.writesEnabled) throw Error(state.reason || "Deposits open when the site goes live.");
  const w = await store.get(`window:${id}`);
  if (!w?.offering) throw Error("Window not found.");
  const o = await book(w.offering);
  if (o.status !== "open" || Date.now() > o.closesAt * 1000 - 5_000) throw Error("This window has closed.");
  const amount = BigInt(lamports);
  if (amount < cfg.minDeposit || amount > cfg.maxDeposit) throw Error(`Deposit between ${Number(cfg.minDeposit) / 1e9} and ${Number(cfg.maxDeposit) / 1e9} SOL.`);
  const { headroom } = await import("./core.mjs");
  const p = await position(w.offering, wallet);
  const room = headroom(o, p);
  if (amount > room) throw Error(room < cfg.minDeposit ? "Your wallet has reached its cap for this window." : `Your wallet can add up to ${Number(room) / 1e9} SOL before its cap.`);
  const ixs = [];
  if (!p && cfg.deliveryFee > 0n) ixs.push(web3.SystemProgram.transfer({ fromPubkey: new web3.PublicKey(wallet), toPubkey: operator().publicKey, lamports: Number(cfg.deliveryFee) }));
  ixs.push(toIx(await commitIx(wallet, o, amount)));
  return { ixs };
}

/** Live view of one window for the page: on-chain totals plus the viewer's position. */
export async function view(w, wallet) {
  const o = await book(w.offering);
  const out = { ...w, live: { raised: o.raised, wallets: o.backers, status: o.status, closesAt: o.closesAt * 1000, phase: phase(o), mint: o.status === "launched" ? o.mint : null, walletCap: o.walletCap } };
  if (wallet) {
    const p = await position(w.offering, wallet).catch(() => null);
    const { headroom } = await import("./core.mjs");
    out.you = { deposited: p?.committed || (w.result?.deposited?.[wallet] ?? "0"), room: o.status === "open" ? String(headroom(o, p)) : "0" };
  }
  return out;
}

// ---------------------------------------------------------------- settlement (operator-paid)

/** Simulate, journal and send an operator transaction (optionally with a lookup table). */
async function operatorSend(w, kind, ixs, extraSigners = [], meta = {}) {
  const c = connection(), op = operator(), cfg = settings();
  const tables = [];
  if (LOOKUP_TABLE !== SYSTEM) {
    const t = (await c.getAddressLookupTable(new web3.PublicKey(LOOKUP_TABLE))).value;
    if (!t) throw Error("The launch address table is missing.");
    tables.push(t);
  }
  const build = async (units) => {
    const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
    const tx = new web3.VersionedTransaction(new web3.TransactionMessage({ payerKey: op.publicKey, recentBlockhash: blockhash, instructions: [...budgetIxs(units, cfg.priority), ...ixs] }).compileToV0Message(tables));
    tx.sign([op, ...extraSigners]);
    if (tx.serialize().length > 1232) throw Error("Transaction too large.");
    return { tx, lastValidBlockHeight };
  };
  const probe = await build(1_400_000);
  const sim = await c.simulateTransaction(probe.tx, { sigVerify: false, commitment: "confirmed" });
  if (sim.value.err) throw Error(`Simulation failed: ${JSON.stringify(sim.value.err)} ${(sim.value.logs || []).slice(-2).join(" | ")}`);
  const { tx, lastValidBlockHeight } = await build(Math.min(1_400_000, Math.ceil((sim.value.unitsConsumed || 300_000) * 1.15) + 5_000));
  const signature = bs58.encode(tx.signatures[0]);
  w.journal = { kind, signature, lastValidBlockHeight, ...meta };
  await store.set(`window:${w.id}`, w); // journaled before broadcast
  const raw = Buffer.from(tx.serialize());
  await c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 3 });
  const st = await confirm(signature, raw, 40_000);
  if (st.status === "pending") return null; // reconciled on the next call
  w.journal = null;
  if (st.status !== "ok") { await store.set(`window:${w.id}`, w); throw Error(`${kind} failed on chain: ${JSON.stringify(st.err || st.status)}`); }
  return signature;
}

/**
 * Simulated, signed operator transaction for the fee bot. The caller journals `signature` and
 * `lastValidBlockHeight` before calling `send()`, which rebroadcasts until it confirms and
 * throws if it failed on chain or did not land.
 */
export async function sendOperator(ixs, extraSigners = []) {
  const c = connection(), op = operator(), cfg = settings();
  const build = async (units) => {
    const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
    const tx = new web3.VersionedTransaction(new web3.TransactionMessage({ payerKey: op.publicKey, recentBlockhash: blockhash, instructions: [...budgetIxs(units, cfg.priority), ...ixs] }).compileToLegacyMessage());
    tx.sign([op, ...extraSigners]);
    if (tx.serialize().length > 1232) throw Error("Transaction too large.");
    return { tx, lastValidBlockHeight };
  };
  const probe = await build(1_400_000);
  const sim = await c.simulateTransaction(probe.tx, { sigVerify: false, commitment: "confirmed" });
  if (sim.value.err) throw Error(`Simulation failed: ${JSON.stringify(sim.value.err)} ${(sim.value.logs || []).slice(-2).join(" | ")}`);
  const { tx, lastValidBlockHeight } = await build(Math.min(1_400_000, Math.ceil((sim.value.unitsConsumed || 200_000) * 1.15) + 5_000));
  const signature = bs58.encode(tx.signatures[0]), raw = Buffer.from(tx.serialize());
  return { signature, lastValidBlockHeight, send: async () => {
    await c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 3 });
    const st = await confirm(signature, raw, 40_000);
    if (st.status === "failed") throw Error(`Transaction failed: ${JSON.stringify(st.err)}`);
    if (st.status !== "ok") throw Error("Transaction still confirming; it is reconciled on the next run.");
    return signature;
  } };
}

/** Status of a journaled signature: "ok", "failed", "pending" or "expired". */
export async function journalStatus(j) {
  const c = connection();
  const s = (await c.getSignatureStatuses([j.signature], { searchTransactionHistory: true })).value[0];
  if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return s.err ? "failed" : "ok";
  return (await c.getBlockHeight("confirmed")) > j.lastValidBlockHeight ? "expired" : "pending";
}

/**
 * Advance one window by at most `budget` transactions. Safe to run concurrently and repeatedly:
 * the program rejects a second launch, a second delivery and a second refund, and every
 * transaction is simulated before it is sent. Phases come from chain state, not the store.
 */
export async function settle(id, budget = 4) {
  let w = await store.get(`window:${id}`);
  if (!w) throw Error("Window not found.");
  // Records from the earlier custodial flow have no offering; they are never settled here.
  if (!w.offering || w.status === "done" || Date.now() < w.closesAt + 5_000) return w;
  if (w.journal) {
    const st = await journalStatus(w.journal);
    if (st === "pending") return w;
    w.journal = null;
    await store.set(`window:${id}`, w);
  }
  const op = operator(), opKey = op.publicKey.toBase58();
  while (budget-- > 0) {
    const o = await book(w.offering), p = phase(o);
    if (p === "open") break;
    // Freeze who deposited what before anything closes positions (fee split and receipts).
    if (!w.result && (p === "launching" || p === "delivering" || p === "refunding")) {
      const list = await positions(w.offering);
      const deposited = Object.fromEntries(list.map((x) => [x.wallet, x.committed]));
      w.result = { deposited, accepted: o.status === "refunding" ? {} : deposited, wallets: list.length, raised: o.raised };
      await store.set(`window:${id}`, w);
    }
    if (p === "empty") break; // nothing deposited; the creation budget is returned after the refund delay
    if (p === "launching") {
      w.status = "launching";
      const state = await live();
      const g = await connection().getAccountInfo(new web3.PublicKey(PUMP_GLOBAL), "confirmed");
      if (!g || g.owner.toBase58() !== PUMP) throw Error("Pump global account could not be verified.");
      const mint = web3.Keypair.generate();
      const ix = await launchIx(opKey, mint.publicKey.toBase58(), o, state.config, pumpGlobal(g));
      try {
        const sig = await operatorSend(w, "launch", [toIx(ix)], [mint], { mint: mint.publicKey.toBase58() });
        if (!sig) return w;
        w.launchSignature = sig;
      } catch (e) {
        w.launchError = String(e.message).slice(0, 300);
        w.launchAttempts = (w.launchAttempts || 0) + 1;
        await store.set(`window:${id}`, w);
        throw e;
      }
      continue;
    }
    if (p === "delivering") {
      w.status = "delivering"; w.mint = o.mint;
      const open = await positions(w.offering);
      if (!open.length) { w.status = "done"; w.doneAt = Date.now(); await store.set(`window:${id}`, w); break; }
      let batch = open.slice(0, 2), sig;
      try {
        sig = await operatorSend(w, "deliver", await Promise.all(batch.map(async (x) => toIx(await claimIx(opKey, x.wallet, o)))), [], { wallets: batch.map((x) => x.wallet) });
      } catch (e) {
        if (batch.length === 1 || !/too large/.test(e.message)) throw e;
        batch = batch.slice(0, 1);
        sig = await operatorSend(w, "deliver", [toIx(await claimIx(opKey, batch[0].wallet, o))], [], { wallets: [batch[0].wallet] });
      }
      if (!sig) return w;
      for (const x of batch) w.delivered[x.wallet] = sig;
      await store.set(`window:${id}`, w);
      continue;
    }
    if (p === "refunding") {
      w.status = "refunding";
      const open = await positions(w.offering);
      if (!open.length && o.status === "refunding") { w.status = "done"; w.doneAt = Date.now(); await store.set(`window:${id}`, w); break; }
      const batch = open.slice(0, 4);
      const ixs = batch.length ? await Promise.all(batch.map(async (x) => toIx(await refundIx(opKey, o, x.wallet)))) : [toIx(await refundIx(opKey, o))];
      const sig = await operatorSend(w, "refund", ixs, [], { wallets: batch.map((x) => x.wallet) });
      if (!sig) return w;
      for (const x of batch) w.refunded[x.wallet] = sig;
      await store.set(`window:${id}`, w);
      continue;
    }
    break;
  }
  await store.set(`window:${id}`, w);
  return w;
}

export { configAddress, PROGRAM };
