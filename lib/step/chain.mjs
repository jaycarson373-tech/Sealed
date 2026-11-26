// STEP on chain: deposit transactions, deposit indexing, the pooled pump.fun create-and-buy,
// token delivery and refunds. The operator wallet (STEP_OPERATOR_PRIVATE_KEY, server only) holds
// deposits during the window, is the pump.fun creator of every coin, and signs settlement.
import { createHash } from "node:crypto";
import bs58 from "bs58";
import BN from "bn.js";
import legacy from "../pump-legacy.cjs";
import { LAMPORTS, MEMO, CREATE_MEMO, TOKEN_DECIMALS, settings, validateDraft, totals, accept, allocate, refunds } from "./core.mjs";
import * as store from "./store.mjs";

const { web3, pump, spl } = legacy;
const MEMO_PROGRAM = new web3.PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const NATIVE_SOL = new web3.PublicKey("So11111111111111111111111111111111111111112");

export const connection = () => new web3.Connection(process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", "confirmed");

let cachedOperator;
export function operator() {
  if (cachedOperator) return cachedOperator;
  const v = process.env.STEP_OPERATOR_PRIVATE_KEY?.trim();
  if (!v) throw Error("STEP is not configured yet.");
  const bytes = v.startsWith("[") ? Uint8Array.from(JSON.parse(v)) : bs58.decode(v);
  if (bytes.length !== 64) throw Error("STEP operator key is invalid.");
  return (cachedOperator = web3.Keypair.fromSecretKey(bytes));
}
export const operatorAddress = () => operator().publicKey.toBase58();

const memoIx = (text, signer) => new web3.TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from(text, "utf8") });

export const draftHash = (draft) => createHash("sha256").update(JSON.stringify(draft)).digest("hex").slice(0, 24);

/** Unsigned transfer + memo for the connected wallet to sign. */
export async function paymentTx(wallet, lamports, memo) {
  const from = new web3.PublicKey(wallet), c = connection();
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
  const tx = new web3.Transaction({ feePayer: from, blockhash, lastValidBlockHeight })
    .add(web3.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }))
    .add(web3.SystemProgram.transfer({ fromPubkey: from, toPubkey: operator().publicKey, lamports: Number(lamports) }))
    .add(memoIx(memo, from));
  const sim = await c.simulateTransaction(tx);
  if (sim.value.err) throw Error("Your wallet can't cover this payment plus network fees.");
  return { wire: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), lastValidBlockHeight };
}

/** Parse a confirmed transaction into a STEP payment, or null. */
export function readPayment(tx, expectedMemo) {
  if (!tx || tx.meta?.err) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => (k.pubkey ? k.pubkey.toBase58() : String(k)));
  const op = operatorAddress();
  const ixs = tx.transaction.message.instructions;
  const memo = ixs.find((ix) => ix.programId?.toBase58?.() === MEMO_PROGRAM.toBase58());
  const memoText = memo?.parsed ?? (memo?.data ? Buffer.from(bs58.decode(memo.data)).toString("utf8") : null);
  if (memoText !== expectedMemo) return null;
  const transfers = ixs.filter((ix) => ix.program === "system" && ix.parsed?.type === "transfer" && ix.parsed.info.destination === op);
  if (transfers.length !== 1) return null;
  const from = transfers[0].parsed.info.source;
  if (from !== keys[0]) return null; // the fee payer is the depositor
  return { wallet: from, lamports: BigInt(transfers[0].parsed.info.lamports), signature: tx.transaction.signatures[0], blockTime: tx.blockTime };
}

/** Verify a signed wire is exactly the reviewed payment, then send and confirm it. */
export async function sendPayment(wire, wallet, lamports, memo) {
  const tx = web3.Transaction.from(Buffer.from(wire, "base64"));
  if (tx.feePayer?.toBase58() !== wallet || !tx.verifySignatures(false)) throw Error("The wallet signature does not match this review.");
  const t = tx.instructions.find((ix) => ix.programId.equals(web3.SystemProgram.programId));
  const m = tx.instructions.find((ix) => ix.programId.equals(MEMO_PROGRAM));
  if (!t || !m || m.data.toString("utf8") !== memo || tx.instructions.length > 4) throw Error("The transaction was changed after review.");
  const decoded = web3.SystemInstruction.decodeTransfer(t);
  if (!decoded.toPubkey.equals(operator().publicKey) || BigInt(decoded.lamports) !== BigInt(lamports)) throw Error("The transaction was changed after review.");
  const c = connection();
  const signature = await c.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 3 });
  const res = await c.confirmTransaction({ signature, blockhash: tx.recentBlockhash, lastValidBlockHeight: tx.lastValidBlockHeight ?? (await c.getBlockHeight()) + 150 }, "confirmed");
  if (res.value.err) throw Error("The payment failed on chain. Nothing was charged beyond network fees.");
  return signature;
}

// ---------------------------------------------------------------- windows

export async function createWindow(draft, wallet, signature) {
  const terms = validateDraft(draft), cfg = settings();
  const hash = draftHash({ ...terms, wallet });
  const existing = await store.get(`window:${hash}`);
  if (existing) return existing;
  const tx = await connection().getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const paid = readPayment(tx, CREATE_MEMO(hash));
  if (!paid || paid.wallet !== wallet || paid.lamports < cfg.launchFee) throw Error("The launch fee payment was not found.");
  const opensAt = (tx.blockTime || Math.floor(Date.now() / 1000)) * 1000;
  const w = { id: hash, ...terms, creator: wallet, feeSignature: signature, opensAt, closesAt: opensAt + terms.minutes * 60_000, status: "open", createdAt: Date.now() };
  await store.set(`window:${hash}`, w);
  return w;
}

/** All deposits for a window, read from the operator's transaction history. */
export async function deposits(w) {
  const c = connection(), memo = MEMO(w.id), out = [], late = [];
  let before;
  for (let page = 0; page < 10; page++) {
    const sigs = await c.getSignaturesForAddress(operator().publicKey, { before, limit: 1000 }, "confirmed");
    if (!sigs.length) break;
    const candidates = sigs.filter((s) => !s.err && s.memo && s.memo.includes(memo));
    for (let i = 0; i < candidates.length; i += 50) {
      const txs = await c.getParsedTransactions(candidates.slice(i, i + 50).map((s) => s.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      for (const tx of txs) {
        const p = readPayment(tx, memo);
        if (!p) continue;
        ((p.blockTime || 0) * 1000 <= w.closesAt ? out : late).push(p);
      }
    }
    if ((sigs.at(-1).blockTime || 0) * 1000 < w.opensAt - 60_000) break;
    before = sigs.at(-1).signature;
  }
  return { deposits: out, late };
}

// ---------------------------------------------------------------- settlement

// The pump.fun create-and-buy is ~1,220 bytes, so it carries only a compute limit (no priority fee).
export async function sendOperator(ixs, extraSigners = [], { priority = true } = {}) {
  const c = connection(), op = operator();
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
  const budget = [web3.ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 })];
  if (priority) budget.push(web3.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
  const tx = new web3.Transaction({ feePayer: op.publicKey, blockhash, lastValidBlockHeight }).add(...budget, ...ixs);
  if (tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length > 1232) throw Error("Transaction too large.");
  tx.sign(op, ...extraSigners);
  const sim = await c.simulateTransaction(tx);
  if (sim.value.err) throw Error(`Simulation failed: ${JSON.stringify(sim.value.err)} ${(sim.value.logs || []).slice(-2).join(" | ")}`);
  const signature = bs58.encode(tx.signature);
  return { tx, signature, blockhash, lastValidBlockHeight, send: async () => {
    await c.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 3 });
    const r = await c.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
    if (r.value.err) throw Error(`Transaction failed: ${JSON.stringify(r.value.err)}`);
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

const keyed = (m) => Object.fromEntries([...m].map(([k, v]) => [k, v.toString()]));
const unkeyed = (o) => new Map(Object.entries(o || {}).map(([k, v]) => [k, BigInt(v)]));

/**
 * Advance one closed window by at most a few transactions (serverless time budget).
 * Phases: closed → (launching → delivering) → refunding → done. Each sent transaction is
 * journaled in the window record before broadcast and reconciled on the next call.
 */
export async function settle(id, budget = 4) {
  const w = await store.get(`window:${id}`);
  if (!w) throw Error("Window not found.");
  if (Date.now() < w.closesAt + 20_000) return w;
  if (w.status === "done") return w;
  const cfg = settings(), c = connection(), op = operator();

  // Reconcile an interrupted transaction first.
  if (w.journal) {
    const st = await journalStatus(w.journal);
    if (st === "pending") return w;
    if (st === "ok") applyJournal(w, w.journal);
    w.journal = null;
    await store.set(`window:${id}`, w);
  }

  if (w.status === "open") {
    const { deposits: dep, late } = await deposits(w);
    const t = totals(dep);
    const global = await new pump.OnlinePumpSdk(c).fetchGlobal();
    const feeConfig = await new pump.OnlinePumpSdk(c).fetchFeeConfig().catch(() => null);
    const tokensFor = (lamports) => lamports <= 0n ? 0n : BigInt(pump.getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: new BN(lamports.toString()), quoteMint: NATIVE_SOL }).toString());
    const r = accept(t, { capBps: w.capBps, deliveryFee: cfg.deliveryFee, minRaise: cfg.minRaise, maxRaise: cfg.maxRaise }, tokensFor);
    const back = refunds(r);
    for (const [k, v] of totals(late)) back.set(k, (back.get(k) || 0n) + v); // deposits after close are returned in full
    w.result = { status: r.status, pooled: r.pooled.toString(), accepted: keyed(r.accepted), refunds: keyed(back), deposited: keyed(t), depositCount: dep.length, lateCount: late.length };
    w.status = r.status === "launch" ? "launching" : "refunding";
    w.delivered = {}; w.refunded = {};
    await store.set(`window:${id}`, w);
  }

  while (budget-- > 0) {
    if (w.status === "launching") {
      const mint = web3.Keypair.generate();
      const global = await new pump.OnlinePumpSdk(c).fetchGlobal();
      const pooled = BigInt(w.result.pooled);
      const feeConfig = await new pump.OnlinePumpSdk(c).fetchFeeConfig().catch(() => null);
      const tokens = BigInt(pump.getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: new BN((pooled * 98n / 100n).toString()), quoteMint: NATIVE_SOL }).toString());
      const ixs = await pump.PUMP_SDK.createV2AndBuyInstructions({ global, mint: mint.publicKey, name: w.name, symbol: w.symbol, uri: w.uri, creator: op.publicKey, user: op.publicKey, amount: new BN(tokens.toString()), solAmount: new BN(pooled.toString()), mayhemMode: false });
      const prepared = await sendOperator(ixs, [mint], { priority: false });
      w.journal = { kind: "launch", signature: prepared.signature, lastValidBlockHeight: prepared.lastValidBlockHeight, mint: mint.publicKey.toBase58() };
      await store.set(`window:${id}`, w);
      await prepared.send();
      applyJournal(w, w.journal);
      w.journal = null;
      await store.set(`window:${id}`, w);
    } else if (w.status === "allocating") {
      w.tokensBought = (await tokenBalance(w.mint)).toString();
      w.allocations = keyed(allocate(BigInt(w.tokensBought), unkeyed(w.result.accepted)));
      w.status = "delivering";
      await store.set(`window:${id}`, w);
    } else if (w.status === "delivering") {
      const todo = Object.entries(w.allocations).filter(([k, v]) => !w.delivered[k] && BigInt(v) > 0n).slice(0, 6);
      if (!todo.length) { w.status = "refunding"; await store.set(`window:${id}`, w); continue; }
      const mint = new web3.PublicKey(w.mint), program = spl.TOKEN_2022_PROGRAM_ID;
      const src = spl.getAssociatedTokenAddressSync(mint, op.publicKey, false, program);
      const ixs = todo.flatMap(([owner, amount]) => {
        const dst = spl.getAssociatedTokenAddressSync(mint, new web3.PublicKey(owner), false, program);
        return [spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, dst, new web3.PublicKey(owner), mint, program),
          spl.createTransferCheckedInstruction(src, mint, dst, op.publicKey, BigInt(amount), TOKEN_DECIMALS, [], program)];
      });
      const prepared = await sendOperator(ixs);
      w.journal = { kind: "deliver", signature: prepared.signature, lastValidBlockHeight: prepared.lastValidBlockHeight, wallets: todo.map(([k]) => k) };
      await store.set(`window:${id}`, w);
      await prepared.send();
      applyJournal(w, w.journal); w.journal = null;
      await store.set(`window:${id}`, w);
    } else if (w.status === "refunding") {
      const todo = Object.entries(w.result.refunds).filter(([k, v]) => !w.refunded[k] && BigInt(v) > 5_000n).slice(0, 12);
      if (!todo.length) { w.status = "done"; w.doneAt = Date.now(); await store.set(`window:${id}`, w); break; }
      const ixs = todo.map(([to, v]) => web3.SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: new web3.PublicKey(to), lamports: Number(BigInt(v)) }));
      const prepared = await sendOperator(ixs);
      w.journal = { kind: "refund", signature: prepared.signature, lastValidBlockHeight: prepared.lastValidBlockHeight, wallets: todo.map(([k]) => k) };
      await store.set(`window:${id}`, w);
      await prepared.send();
      applyJournal(w, w.journal); w.journal = null;
      await store.set(`window:${id}`, w);
    } else break;
  }
  return w;
}

function applyJournal(w, j) {
  if (j.kind === "launch") { w.mint = j.mint; w.launchSignature = j.signature; w.status = "allocating"; }
  if (j.kind === "deliver") for (const k of j.wallets) w.delivered[k] = j.signature;
  if (j.kind === "refund") for (const k of j.wallets) w.refunded[k] = j.signature;
}

async function tokenBalance(mint) {
  const ata = spl.getAssociatedTokenAddressSync(new web3.PublicKey(mint), operator().publicKey, false, spl.TOKEN_2022_PROGRAM_ID);
  const b = await connection().getTokenAccountBalance(ata, "confirmed");
  return BigInt(b.value.amount);
}

export const lamportsToSol = (l) => Number(BigInt(l)) / Number(LAMPORTS);
