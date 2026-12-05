// STEP pooled launch: pure rules shared by the server, tests and the fee bot.
// Deposits, the window and the per-wallet cap live in the launch program (programs/enigma):
// each window is an on-chain offering filed by the STEP operator, so STEP is the pump.fun
// creator of every coin. All amounts are integer base units (lamports, raw token units).

export const LAMPORTS = 1_000_000_000n;
export const TOKEN_DECIMALS = 6;
export const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 6n; // pump.fun coins: 1B tokens, 6 decimals
export const REFUND_DELAY_MS = 86_400_000; // programs/enigma REFUND_DELAY
export const MINUTES = [5, 10, 15, 30, 60];
export const CAPS = [50, 100]; // basis points of supply; the program rejects anything above 100

export function settings(env = process.env) {
  const lamports = (name, fallback) => {
    const v = env[name]?.trim();
    if (!v) return fallback;
    if (!/^\d+$/.test(v)) throw Error(`${name} must be whole lamports.`);
    return BigInt(v);
  };
  return {
    launchFee: lamports("STEP_LAUNCH_FEE_LAMPORTS", 30_000_000n),      // 0.03 SOL to open a window (covers the on-chain filing)
    deliveryFee: lamports("STEP_DELIVERY_FEE_LAMPORTS", 3_000_000n),   // 0.003 SOL per depositing wallet (token account rent + fees)
    minDeposit: lamports("STEP_MIN_DEPOSIT_LAMPORTS", 50_000_000n),    // 0.05 SOL
    maxDeposit: lamports("STEP_MAX_DEPOSIT_LAMPORTS", 10_000_000_000n),// 10 SOL per transaction
    priority: Number(lamports("STEP_PRIORITY_MICROLAMPORTS", 100_000n)), // compute-unit price for operator transactions
  };
}

/** Validate creator input for a new window. */
export function validateDraft(d) {
  const name = String(d?.name || "").trim(), symbol = String(d?.symbol || "").trim(), uri = String(d?.uri || "");
  if (!name || new TextEncoder().encode(name).length > 32) throw Error("Use a name up to 32 bytes.");
  if (!/^[A-Za-z0-9]{1,10}$/.test(symbol)) throw Error("Use 1–10 letters or digits for the ticker.");
  if (!/^https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/metadata\/[a-f0-9]{64}\.json$/.test(uri) || uri.length > 200) throw Error("Upload the coin image and details first.");
  const minutes = Number(d?.minutes);
  if (!MINUTES.includes(minutes)) throw Error("Choose a 5, 10, 15, 30 or 60 minute window.");
  const capBps = Number(d?.capBps);
  if (!CAPS.includes(capBps)) throw Error("Choose a 0.5% or 1% wallet cap.");
  return { name, symbol, uri, minutes, capBps };
}

/** Tokens the no-fee virtual curve assigns to `raised` lamports (programs/enigma/src/math.rs `sold`). */
export function sold(raised, vToken, vPair) {
  const g = BigInt(raised), vt = BigInt(vToken), vq = BigInt(vPair);
  const k = vt * vq, den = vq + g;
  return vt - (k / den + (k % den ? 1n : 0n));
}

/**
 * The most a wallet can still deposit before the program rejects it: its cumulative curve
 * weight must stay within the window's wallet cap, and the pool must stay below the curve's
 * real token supply. `position` is the wallet's on-chain position or null.
 */
export function headroom(book, position) {
  const raised = BigInt(book.raised), total = BigInt(book.totalWeight), cap = BigInt(book.walletCap);
  const used = position ? BigInt(position.weight) : 0n;
  if (used >= cap) return 0n;
  const fits = (x) => {
    const t = sold(raised + x, book.vToken, book.vPair);
    return t < BigInt(book.curveSupply) && used + (t - total) <= cap;
  };
  let lo = 0n, hi = 1_000_000n * LAMPORTS;
  while (lo < hi) { const m = (lo + hi + 1n) / 2n; if (fits(m)) lo = m; else hi = m - 1n; }
  return lo;
}

/** Phase of a window from its on-chain offering and the clock. */
export function phase(book, now = Date.now()) {
  if (book.status === "launched") return "delivering";
  if (book.status === "refunding") return "refunding";
  const close = book.closesAt * 1000;
  if (now < close) return "open";
  if (BigInt(book.raised) === 0n) return now >= close + REFUND_DELAY_MS ? "refunding" : "empty";
  return now >= close + REFUND_DELAY_MS ? "refunding" : "launching";
}

export const sol = (l) => (Number(l) / 1e9).toFixed(4).replace(/\.?0+$/, "");

/**
 * Split one coin's creator fee: `contributorBps` (default 50%) to the window's contributors pro
 * rata to the SOL each deposited, the rest to the coin's own liquidity. Integer dust goes to liquidity.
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
