// STEP pooled launch: pure rules shared by the server, worker and tests.
// All amounts are integer base units (lamports, raw token units) as BigInt.

export const LAMPORTS = 1_000_000_000n;
export const TOKEN_DECIMALS = 6;
export const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 6n; // pump.fun coins: 1B tokens, 6 decimals

export function settings(env = process.env) {
  const lamports = (name, fallback) => {
    const v = env[name]?.trim();
    if (!v) return fallback;
    if (!/^\d+$/.test(v)) throw Error(`${name} must be whole lamports.`);
    return BigInt(v);
  };
  return {
    launchFee: lamports("STEP_LAUNCH_FEE_LAMPORTS", 30_000_000n),      // 0.03 SOL to open a window
    deliveryFee: lamports("STEP_DELIVERY_FEE_LAMPORTS", 3_000_000n),   // 0.003 SOL per depositing wallet (token account rent + fees)
    minDeposit: lamports("STEP_MIN_DEPOSIT_LAMPORTS", 50_000_000n),    // 0.05 SOL
    maxDeposit: lamports("STEP_MAX_DEPOSIT_LAMPORTS", 10_000_000_000n),// 10 SOL per transaction
    minRaise: lamports("STEP_MIN_RAISE_LAMPORTS", 1_000_000_000n),     // below this everyone is refunded
    maxRaise: lamports("STEP_MAX_RAISE_LAMPORTS", 50_000_000_000n),    // pooled buy is capped; the excess is refunded pro rata
  };
}

export const MEMO = (id) => `step:${id}`;
export const CREATE_MEMO = (hash) => `step-new:${hash}`;

/** Validate creator input for a new window. */
export function validateDraft(d) {
  const name = String(d?.name || "").trim(), symbol = String(d?.symbol || "").trim(), uri = String(d?.uri || "");
  if (!name || new TextEncoder().encode(name).length > 32) throw Error("Use a name up to 32 bytes.");
  if (!/^[A-Za-z0-9]{1,10}$/.test(symbol)) throw Error("Use 1–10 letters or digits for the ticker.");
  if (!/^https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/metadata\/[a-f0-9]{64}\.json$/.test(uri)) throw Error("Upload the coin image and details first.");
  const minutes = Number(d?.minutes);
  if (![5, 10, 15, 30, 60].includes(minutes)) throw Error("Choose a 5, 10, 15, 30 or 60 minute window.");
  const capBps = Number(d?.capBps);
  if (![100, 200, 300].includes(capBps)) throw Error("Choose a 1%, 2% or 3% wallet cap.");
  return { name, symbol, uri, minutes, capBps };
}

/** Sum deposits per wallet. `deposits` = [{ wallet, lamports, signature, blockTime }]. */
export function totals(deposits) {
  const by = new Map();
  for (const d of deposits) by.set(d.wallet, (by.get(d.wallet) || 0n) + BigInt(d.lamports));
  return by;
}

/**
 * Decide how much of each wallet's SOL goes into the pooled buy.
 * Every accepted lamport buys at the same price (one buy, pro-rata tokens), so a cap on
 * tokens is a cap on accepted SOL at the pool's average price. `tokensFor(lamports)` returns
 * the pump.fun curve output for one buy of that size. The cap is solved by iterating, since a
 * smaller pool means a lower average price.
 */
export function accept(totalsByWallet, { capBps, deliveryFee, minRaise, maxRaise }, tokensFor) {
  const wallets = [...totalsByWallet.entries()].map(([wallet, deposited]) => ({ wallet, deposited, usable: deposited > deliveryFee ? deposited - deliveryFee : 0n }));
  const raised = wallets.reduce((t, w) => t + w.usable, 0n);
  if (raised < minRaise) return { status: "refund", accepted: new Map(), pooled: 0n, wallets };
  const capTokens = TOTAL_SUPPLY * BigInt(capBps) / 10000n;
  let limit = maxRaise; // per-wallet SOL ceiling from the token cap
  let accepted = new Map();
  for (let i = 0; i < 8; i++) {
    accepted = new Map(wallets.map((w) => [w.wallet, w.usable < limit ? w.usable : limit]));
    let pooled = [...accepted.values()].reduce((t, v) => t + v, 0n);
    if (pooled > maxRaise) { // scale everyone down to the pooled maximum
      accepted = new Map([...accepted].map(([k, v]) => [k, v * maxRaise / pooled]));
      pooled = [...accepted.values()].reduce((t, v) => t + v, 0n);
    }
    const tokens = tokensFor(pooled);
    if (tokens <= 0n) break;
    const next = capTokens * pooled / tokens; // SOL that buys exactly the cap at this average price
    if (next >= limit) break;
    limit = next;
  }
  const pooled = [...accepted.values()].reduce((t, v) => t + v, 0n);
  if (pooled < minRaise) return { status: "refund", accepted: new Map(), pooled: 0n, wallets };
  return { status: "launch", accepted, pooled, wallets };
}

/** Split the tokens bought by the pooled buy, pro rata to accepted SOL. Dust stays with the operator. */
export function allocate(tokensBought, accepted) {
  const pooled = [...accepted.values()].reduce((t, v) => t + v, 0n);
  const out = new Map();
  if (pooled === 0n) return out;
  for (const [w, a] of accepted) if (a > 0n) out.set(w, tokensBought * a / pooled);
  return out;
}

/** SOL each wallet gets back: everything not accepted into the buy, minus the delivery fee when tokens are delivered. */
export function refunds(result) {
  const out = new Map();
  for (const w of result.wallets) {
    const acc = result.accepted.get(w.wallet) || 0n;
    const back = result.status === "refund" ? w.deposited : w.deposited - (acc > 0n ? acc : 0n) - (acc > 0n ? (w.deposited - w.usable) : 0n);
    if (back > 0n) out.set(w.wallet, back);
  }
  return out;
}

export const sol = (l) => (Number(l) / 1e9).toFixed(4).replace(/\.?0+$/, "");

/**
 * Split one coin's creator fee: `contributorBps` (default 50%) to the window's contributors pro
 * rata to the SOL each had accepted into the pooled buy, the rest to the coin's own liquidity.
 * Integer dust goes to liquidity.
 */
export function splitFee(fee, accepted, contributorBps = 5000) {
  const pool = fee * BigInt(contributorBps) / 10000n;
  const entries = [...accepted].filter(([, v]) => v > 0n);
  const total = entries.reduce((t, [, v]) => t + v, 0n);
  const shares = new Map();
  if (total === 0n) return { liquidity: fee, shares };
  let given = 0n;
  for (const [w, v] of entries) { const s = pool * v / total; if (s > 0n) { shares.set(w, s); given += s; } }
  return { liquidity: fee - given, shares };
}
