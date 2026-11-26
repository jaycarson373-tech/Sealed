// STEP fee bot. STEP's operator is the pump.fun creator of every STEP coin, so pump.fun pays all
// of their creator fees into the operator's two creator vaults (bonding curve and PumpSwap).
// Each run:
//   1. Sweep the creator fees v3 trades leave on each STEP curve (and pool) into the vault.
//   2. Index new vault deposits and attribute each to its coin from pump.fun's fee events.
//      A coin's fee is split 50/50: half owed to that window's contributors pro rata to the SOL
//      they had in the pooled buy, half to the coin's own liquidity.
//   3. Claim the vaults.
//   4. Pay contributors in SOL once a wallet is owed at least STEP_MIN_PAYOUT_LAMPORTS.
//   5. For every coin that has bonded, put its liquidity half into its PumpSwap pool and burn
//      the pool tokens, locking that liquidity.
// Only claimed fees are ever spent (never window deposits), and every transaction is journaled
// before broadcast and reconciled on the next run.
import { createHash } from "node:crypto";
import bs58 from "bs58";
import BN from "bn.js";
import legacy from "../pump-legacy.cjs";
import { splitFee } from "./core.mjs";
import { connection, operator, sendOperator, journalStatus } from "./chain.mjs";
import * as store from "./store.mjs";

const { web3, pump, amm, spl } = legacy;
const KEY = "fees", LEASE = "fees-lease";
const WSOL = new web3.PublicKey("So11111111111111111111111111111111111111112");
const env = (name, fallback) => { const v = process.env[name]?.trim(); return v && /^\d+$/.test(v) ? BigInt(v) : fallback; };
export const feeSettings = () => ({
  contributorBps: Number(env("STEP_CONTRIBUTOR_BPS", 5000n)),
  minClaim: env("STEP_MIN_CLAIM_LAMPORTS", 1_000_000n),        // 0.001 SOL
  minSweep: env("STEP_MIN_SWEEP_LAMPORTS", 2_000_000n),        // 0.002 SOL left on a curve
  minPayout: env("STEP_MIN_PAYOUT_LAMPORTS", 10_000_000n),     // 0.01 SOL per wallet
  minLiquidity: env("STEP_MIN_LIQUIDITY_LAMPORTS", 20_000_000n),// 0.02 SOL per coin
  reserve: env("STEP_GAS_RESERVE_LAMPORTS", 20_000_000n),      // operator keeps this for fees
  interval: Number(env("STEP_FEE_INTERVAL_MS", 600_000n)),     // public trigger: at most every 10 min
  slippage: 2,
});
const big = (v) => BigInt(v || 0);
const plus = (o, k, v) => { o[k] = (big(o[k]) + v).toString(); };
const empty = () => ({ claimed: "0", spent: "0", coins: {}, owed: {}, paid: {}, cursors: {}, pools: {}, unattributed: "0", pending: null, receipts: [], lastRun: 0 });
const cash = (s) => big(s.claimed) - big(s.spent);

function receipt(s, kind, signature, amount, coin) {
  s.receipts = [{ kind, signature, amount: amount?.toString(), coin, at: new Date().toISOString() }, ...s.receipts].slice(0, 200);
}

/** STEP coins: mint -> { id, accepted } from launched windows. */
async function stepCoins() {
  const out = {};
  for (const id of await store.ids()) {
    const w = await store.get(`window:${id}`);
    if (w?.mint && w.result?.accepted) out[w.mint] = { id, accepted: new Map(Object.entries(w.result.accepted).map(([k, v]) => [k, BigInt(v)])) };
  }
  return out;
}

function creditCoin(s, coins, mint, fee, bps) {
  const coin = coins[mint];
  if (!coin) { s.unattributed = (big(s.unattributed) + fee).toString(); return; }
  const c = (s.coins[mint] ||= { window: coin.id, earned: "0", liquidityOwed: "0", liquidityAdded: "0", contributors: "0" });
  const { liquidity, shares } = splitFee(fee, coin.accepted, bps);
  plus(c, "earned", fee); plus(c, "liquidityOwed", liquidity);
  for (const [w, v] of shares) { plus(s.owed, w, v); plus(c, "contributors", v); }
}

// ------------------------------------------------------------ journal

async function send(s, ixs, pending, extra = []) {
  const prepared = await sendOperator(ixs, extra);
  s.pending = { ...pending, signature: prepared.signature, lastValidBlockHeight: prepared.lastValidBlockHeight };
  await store.set(KEY, s);
  await prepared.send();
  apply(s, s.pending);
  s.pending = null;
  await store.set(KEY, s);
  return prepared.signature;
}

function apply(s, p) {
  if (p.kind === "payout") {
    let total = 0n;
    for (const [w, v] of Object.entries(p.wallets)) { const a = BigInt(v); s.owed[w] = (big(s.owed[w]) - a).toString(); plus(s.paid, w, a); total += a; if (big(s.owed[w]) <= 0n) delete s.owed[w]; }
    s.spent = (big(s.spent) + total).toString();
    receipt(s, "payout", p.signature, total);
  } else if (p.kind === "lbuy" || p.kind === "ldeposit") {
    const c = s.coins[p.coin], a = BigInt(p.spend);
    c.liquidityOwed = (big(c.liquidityOwed) - a).toString(); plus(c, "liquidityAdded", a);
    s.spent = (big(s.spent) + a).toString();
    receipt(s, p.kind === "lbuy" ? "liquidity buy" : "liquidity deposit", p.signature, a, p.coin);
  } else if (p.kind === "claim") {
    s.claimed = (big(s.claimed) + BigInt(p.amount)).toString(); // the vault balance read just before the claim; a claim takes all of it
    receipt(s, "claim", p.signature, BigInt(p.amount));
  } else receipt(s, p.kind, p.signature, p.amount ? BigInt(p.amount) : undefined, p.coin);
}

// ------------------------------------------------------------ fee attribution (pump.fun events)

const EVENT = (name) => createHash("sha256").update(`event:${name}`).digest().subarray(0, 8).toString("hex");
const TRADE = EVENT("TradeEvent"), AMM_BUY = EVENT("BuyEvent"), AMM_SELL = EVENT("SellEvent");
const SWEEP_CURVE = EVENT("SweepBondingCurveFeeEvent"), SWEEP_POOL = EVENT("SweepPoolFeeEvent");
const EMIT_CPI = "e445a52e51cb9a1d";
const addW = (m, k, v) => { m[k] = (m[k] || 0n) + v; };

export function feeRecipients(creator) {
  const auth = amm.coinCreatorVaultAuthorityPda(creator);
  return new Set([creator, pump.creatorVaultPda(creator), auth, amm.coinCreatorVaultAtaPda(auth, WSOL, spl.TOKEN_PROGRAM_ID)].map((k) => k.toBase58()));
}

function addEvent(raw, creator, recipients, w) {
  const sdk = pump.PUMP_SDK, tag = raw.subarray(0, 8).toString("hex"), body = raw.subarray(8);
  try {
    if (tag === TRADE) { const e = sdk.decodeTradeEventBc(body); if (e.creator.equals(creator)) addW(w.mints, e.mint.toBase58(), BigInt(e.creatorFee.toString())); }
    else if (tag === AMM_BUY || tag === AMM_SELL) { const e = tag === AMM_BUY ? sdk.decodeBuyEventAmm(body) : sdk.decodeSellEventAmm(body); if (e.coinCreator.equals(creator)) addW(w.pools, e.pool.toBase58(), BigInt(e.coinCreatorFee.toString())); }
    else if (tag === SWEEP_CURVE) { const e = sdk.decodeSweepBondingCurveFeeEvent(body); if (recipients.has(e.recipient.toBase58())) addW(w.mints, e.mint.toBase58(), BigInt(e.amount.toString())); }
    else if (tag === SWEEP_POOL) { const e = sdk.decodeSweepPoolFeeEventAmm(body); if (recipients.has(e.recipient.toBase58())) addW(w.mints, e.baseMint.toBase58(), BigInt(e.amount.toString())); }
  } catch { /* not a fee event */ }
}

const txKeys = (tx) => [...(tx?.transaction?.message?.accountKeys || []), ...(tx?.meta?.loadedAddresses?.writable || []), ...(tx?.meta?.loadedAddresses?.readonly || [])];

/** Fee weights per coin (by mint) and per PumpSwap pool for one getTransaction "json" result. */
export function feesFromTransaction(tx, creator) {
  const keys = txKeys(tx), w = { mints: {}, pools: {} }, recipients = feeRecipients(creator);
  const programs = new Set([pump.PUMP_PROGRAM_ID.toBase58(), amm.PUMP_AMM_PROGRAM_ID.toBase58()]);
  let found = false;
  for (const g of tx?.meta?.innerInstructions || []) for (const ix of g.instructions || []) {
    if (!programs.has(keys[ix.programIdIndex])) continue;
    const data = Buffer.from(bs58.decode(ix.data));
    if (data.length <= 16 || data.subarray(0, 8).toString("hex") !== EMIT_CPI) continue;
    found = true; addEvent(data.subarray(8), creator, recipients, w);
  }
  if (!found) for (const line of tx?.meta?.logMessages || []) if (line.startsWith("Program data: ")) addEvent(Buffer.from(line.slice(14), "base64"), creator, recipients, w);
  return w;
}

export function vaultIncrease(tx, vault, kind) {
  const i = txKeys(tx).indexOf(vault);
  if (i < 0) return 0n;
  if (kind === "curve") return BigInt(tx.meta.postBalances[i]) - BigInt(tx.meta.preBalances[i]);
  const amt = (l) => BigInt(l?.find((b) => b.accountIndex === i)?.uiTokenAmount?.amount || "0");
  return amt(tx.meta.postTokenBalances) - amt(tx.meta.preTokenBalances);
}

export function apportion(total, weights) {
  const e = Object.entries(weights).filter(([, v]) => v > 0n), sum = e.reduce((t, [, v]) => t + v, 0n);
  if (total <= 0n || sum === 0n) return {};
  const out = {}; let given = 0n;
  for (const [k, v] of e) { out[k] = total * v / sum; given += out[k]; }
  out[e.sort((x, y) => (y[1] > x[1] ? 1 : -1))[0][0]] += total - given;
  return out;
}

async function rpcBatch(endpoint, calls) {
  const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c }))), signal: AbortSignal.timeout(20000) });
  const out = await r.json();
  if (!Array.isArray(out)) throw Error("RPC batch failed.");
  return out.sort((a, b) => a.id - b.id).map((x) => x.result);
}

async function newSignatures(c, address, cursor, max) {
  const found = []; let before;
  for (let page = 0; page < 3; page++) {
    const sigs = await c.getSignaturesForAddress(address, { until: cursor, before, limit: 1000 }, "confirmed");
    found.push(...sigs.filter((x) => !x.err).map((x) => x.signature));
    if (sigs.length < 1000) break;
    before = sigs.at(-1).signature;
  }
  return found.reverse().slice(0, max);
}

async function poolMint(c, pool) {
  const info = await c.getAccountInfo(new web3.PublicKey(pool), "confirmed");
  return info ? amm.PUMP_AMM_SDK.decodePool(info).baseMint.toBase58() : null;
}

async function indexFees(c, s, coins, bps, max = 300) {
  const op = operator().publicKey;
  const vaults = { curve: pump.creatorVaultPda(op), amm: amm.coinCreatorVaultAtaPda(amm.coinCreatorVaultAuthorityPda(op), WSOL, spl.TOKEN_PROGRAM_ID) };
  let n = 0;
  for (const kind of ["curve", "amm"]) {
    const sigs = await newSignatures(c, vaults[kind], s.cursors[kind], max);
    for (let i = 0; i < sigs.length; i += 25) {
      const chunk = sigs.slice(i, i + 25);
      const txs = await rpcBatch(c.rpcEndpoint, chunk.map((sig) => ({ method: "getTransaction", params: [sig, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" }] })));
      for (const tx of txs) {
        if (!tx || tx.meta?.err) continue;
        const landed = vaultIncrease(tx, vaults[kind].toBase58(), kind);
        if (landed <= 0n) continue;
        const w = feesFromTransaction(tx, op), weights = { ...w.mints };
        for (const [pool, fee] of Object.entries(w.pools)) {
          s.pools[pool] ||= await poolMint(c, pool);
          if (s.pools[pool]) addW(weights, s.pools[pool], fee);
        }
        const shares = apportion(landed, weights);
        if (!Object.keys(shares).length) s.unattributed = (big(s.unattributed) + landed).toString();
        for (const [mint, fee] of Object.entries(shares)) creditCoin(s, coins, mint, fee, bps);
        n++;
      }
      s.cursors[kind] = chunk.at(-1);
    }
  }
  return n;
}

// ------------------------------------------------------------ chain steps

async function curves(c, mints) {
  const out = {};
  for (let i = 0; i < mints.length; i += 100) {
    const part = mints.slice(i, i + 100);
    const infos = await c.getMultipleAccountsInfo(part.map((m) => pump.bondingCurvePda(new web3.PublicKey(m))), "confirmed");
    infos.forEach((info, j) => { if (info) out[part[j]] = pump.PUMP_SDK.decodeBondingCurve(info); });
  }
  return out;
}

async function tokenBalance(c, owner, mint, program) {
  const ata = spl.getAssociatedTokenAddressSync(mint, owner, true, program);
  const b = await c.getTokenAccountBalance(ata, "confirmed").catch(() => null);
  return b ? BigInt(b.value.amount) : 0n;
}

async function addLiquidity(c, s, mint, budget, slippage) {
  const op = operator(), me = op.publicKey, m = new web3.PublicKey(mint);
  const program = (await c.getAccountInfo(m, "confirmed")).owner;
  const pool = pump.canonicalPumpPoolPda(m), sdk = new amm.OnlinePumpAmmSdk(c);
  const half = budget / 2n;
  const held = await tokenBalance(c, me, m, program);
  const swap = await sdk.swapSolanaState(pool, me);
  await send(s, await amm.PUMP_AMM_SDK.buyQuoteInput(swap, new BN(half.toString()), slippage), { kind: "lbuy", coin: mint, spend: half.toString() });
  const base = (await tokenBalance(c, me, m, program)) - held;
  const liq = await sdk.liquiditySolanaState(pool, me);
  let q = amm.PUMP_AMM_SDK.depositQuoteInput(liq, new BN((budget - half).toString()), slippage);
  if (BigInt(q.maxBase.toString()) > base) q = amm.PUMP_AMM_SDK.depositBaseInput(liq, new BN(base.toString()), slippage);
  const quoteUsed = q.quote ? BigInt(q.quote.toString()) : budget - half; // quote-sized deposits use exactly the quote given
  const lpMint = liq.pool.lpMint, lpProgram = (await c.getAccountInfo(lpMint, "confirmed"))?.owner || spl.TOKEN_2022_PROGRAM_ID;
  const lpHeld = await tokenBalance(c, me, lpMint, lpProgram);
  await send(s, await amm.PUMP_AMM_SDK.depositInstructions(liq, q.lpToken, slippage), { kind: "ldeposit", coin: mint, spend: (quoteUsed < budget - half ? quoteUsed : budget - half).toString() });
  const minted = (await tokenBalance(c, me, lpMint, lpProgram)) - lpHeld;
  if (minted > 0n) {
    const ata = spl.getAssociatedTokenAddressSync(lpMint, me, true, lpProgram);
    await send(s, [spl.createBurnInstruction(ata, lpMint, me, minted, [], lpProgram)], { kind: "lp burned", coin: mint, amount: minted.toString() });
  }
}

// ------------------------------------------------------------ run

export async function runFees({ force = false } = {}) {
  const cfg = feeSettings(), c = connection(), op = operator(), me = op.publicKey;
  const lease = await store.get(LEASE);
  if (lease && lease.until > Date.now()) return { skipped: "Another fee run is in progress." };
  const s = { ...empty(), ...((await store.get(KEY)) || {}) };
  if (!force && Date.now() - (s.lastRun || 0) < cfg.interval) return { skipped: "Ran recently.", lastRun: s.lastRun };
  await store.set(LEASE, { until: Date.now() + 70_000 });
  const deadline = Date.now() + 45_000, report = { swept: 0, indexed: 0, claimed: "0", paid: "0", liquidity: "0", notes: [] };
  const time = () => Date.now() < deadline;
  try {
    if (s.pending) {
      const st = await journalStatus(s.pending);
      if (st === "pending") return { ...report, notes: ["A previous transaction is still confirming."] };
      if (st === "ok") apply(s, s.pending);
      s.pending = null; await store.set(KEY, s);
    }
    s.lastRun = Date.now(); await store.set(KEY, s);
    const coins = await stepCoins(), mints = Object.keys(coins);
    const state = await curves(c, mints);

    // 1. Sweep v3 curve fees into the vault (permissionless; it emits the event that names the coin).
    const sweep = mints.filter((m) => state[m] && !state[m].complete && BigInt(state[m].creatorFee?.toString() || "0") >= cfg.minSweep);
    for (let i = 0; i < sweep.length && time(); i += 4) {
      const ixs = await Promise.all(sweep.slice(i, i + 4).map((m) => pump.PUMP_SDK.sweepCreatorFeeInstruction({ payer: me, mint: new web3.PublicKey(m), creator: me, quoteMint: WSOL })));
      try { await send(s, ixs, { kind: "sweep" }); report.swept += ixs.length; } catch (e) { report.notes.push(`Sweep skipped: ${e.message.slice(0, 120)}`); }
    }
    // Bonded coins: sweep pool creator fees every 6 hours.
    for (const m of mints.filter((x) => !state[x] || state[x].complete)) {
      if (!time()) break;
      const cl = s.coins[m];
      if (cl && Date.now() - (cl.poolSweptAt || 0) < 6 * 3600_000) continue;
      try { await send(s, [await pump.PUMP_SDK.sweepPoolCreatorFeeInstruction({ payer: me, mint: new web3.PublicKey(m), coinCreator: me, quoteMint: WSOL })], { kind: "pool sweep", coin: m }); report.swept++; } catch { /* empty bucket or pre-upgrade pool */ }
      (s.coins[m] ||= { window: coins[m].id, earned: "0", liquidityOwed: "0", liquidityAdded: "0", contributors: "0" }).poolSweptAt = Date.now();
    }

    // 2. Attribute vault deposits to coins (50% contributors / 50% liquidity).
    report.indexed = await indexFees(c, s, coins, cfg.contributorBps);
    await store.set(KEY, s);

    // 3. Claim both vaults. Credit what left the vault, never the operator's balance change
    //    (window deposits arrive in the same wallet).
    const online = new pump.OnlinePumpSdk(c);
    const vault = BigInt((await online.getCreatorVaultBalanceBothPrograms(me)).toString());
    if (vault >= cfg.minClaim && time()) {
      // Credited in apply() from the journal, so an interrupted run still counts it once.
      await send(s, await online.collectCoinCreatorFeeInstructions(me, me), { kind: "claim", amount: vault.toString() });
      report.claimed = vault.toString();
    }

    // 4. Contributor payouts in SOL, 15 wallets per transaction.
    const balance = async () => BigInt(await c.getBalance(me, "confirmed"));
    const due = Object.entries(s.owed).filter(([, v]) => BigInt(v) >= cfg.minPayout).sort((a, b) => (BigInt(b[1]) > BigInt(a[1]) ? 1 : -1));
    for (let i = 0; i < due.length && time(); i += 15) {
      const room = cash(s), bal = (await balance()) - cfg.reserve;
      const batch = {}; let total = 0n;
      for (const [w, v] of due.slice(i, i + 15)) { const a = BigInt(v); if (total + a > room || total + a > bal) break; batch[w] = v; total += a; }
      if (!total) { report.notes.push("Payouts wait for more claimed fees."); break; }
      await send(s, Object.entries(batch).map(([to, v]) => web3.SystemProgram.transfer({ fromPubkey: me, toPubkey: new web3.PublicKey(to), lamports: Number(BigInt(v)) })), { kind: "payout", wallets: batch });
      report.paid = (BigInt(report.paid) + total).toString();
    }

    // 5. Bonded coins: liquidity half into the coin's own PumpSwap pool, pool tokens burned.
    for (const [m, cl] of Object.entries(s.coins).sort((a, b) => (big(b[1].liquidityOwed) > big(a[1].liquidityOwed) ? 1 : -1))) {
      if (!time() || Date.now() > deadline - 20_000) break;
      if (big(cl.liquidityOwed) < cfg.minLiquidity) continue;
      if (state[m] && !state[m].complete) continue;                       // held until the coin bonds
      if (!(await c.getAccountInfo(pump.canonicalPumpPoolPda(new web3.PublicKey(m)), "confirmed"))) continue;
      const room = cash(s), bal = (await balance()) - cfg.reserve;
      let budget = big(cl.liquidityOwed); if (budget > room) budget = room; if (budget > bal) budget = bal;
      if (budget < cfg.minLiquidity) { report.notes.push("Liquidity waits for more claimed fees."); break; }
      try { await addLiquidity(c, s, m, budget, cfg.slippage); report.liquidity = (BigInt(report.liquidity) + budget).toString(); }
      catch (e) { report.notes.push(`Liquidity for ${m.slice(0, 6)} paused: ${e.message.slice(0, 120)}`); }
    }
    return report;
  } finally {
    await store.set(KEY, s);
    await store.set(LEASE, { until: 0 });
  }
}

/** Public ledger: per-coin fees, what contributors are owed and were paid, recent receipts. */
export async function feeStatus(wallet) {
  const s = { ...empty(), ...((await store.get(KEY)) || {}) };
  const sum = (o) => Object.values(o).reduce((t, v) => t + big(v), 0n).toString();
  return { split: "50% contributors / 50% liquidity", claimed: s.claimed, paid: sum(s.paid), owed: sum(s.owed), lastRun: s.lastRun,
    coins: s.coins, receipts: s.receipts.slice(0, 30), ...(wallet ? { you: { owed: s.owed[wallet] || "0", paid: s.paid[wallet] || "0" } } : {}) };
}
