import { test } from "node:test";
import assert from "node:assert/strict";
import { accept, allocate, refunds, totals, validateDraft, TOTAL_SUPPLY } from "../lib/step/core.mjs";
const S = 1_000_000_000n;
const cfg = { capBps: 100, deliveryFee: 3_000_000n, minRaise: 1n * S, maxRaise: 50n * S };
// A pump-like concave curve: virtual 30 SOL / 1.073B tokens.
const tokensFor = (l) => { const vt = 1_073_000_000n * 10n ** 6n, vq = 30n * S; return vt - (vt * vq) / (vq + l); };

test("sums deposits per wallet", () => {
  const t = totals([{ wallet: "a", lamports: "5" }, { wallet: "b", lamports: 2n }, { wallet: "a", lamports: 3n }]);
  assert.equal(t.get("a"), 8n); assert.equal(t.get("b"), 2n);
});

test("refunds everyone when the raise is below the minimum", () => {
  const r = accept(new Map([["a", S / 2n], ["b", S / 4n]]), cfg, tokensFor);
  assert.equal(r.status, "refund");
  const back = refunds(r);
  assert.equal(back.get("a"), S / 2n); assert.equal(back.get("b"), S / 4n);
});

test("caps every wallet at 1% of supply at the pooled price and refunds the excess", () => {
  const deposits = new Map([["whale", 20n * S], ...Array.from({ length: 30 }, (_, i) => [`w${i}`, S / 2n])]);
  const r = accept(deposits, cfg, tokensFor);
  assert.equal(r.status, "launch");
  const tokens = tokensFor(r.pooled), alloc = allocate(tokens, r.accepted);
  const cap = TOTAL_SUPPLY / 100n;
  for (const v of alloc.values()) assert.ok(v <= cap + cap / 1000n, `allocation ${v} over cap ${cap}`);
  assert.ok(r.accepted.get("whale") < 20n * S);
  const back = refunds(r);
  assert.ok(back.get("whale") > 0n);
  // Conservation: accepted + delivery fees + refunds equals what was deposited.
  let deposited = 0n, used = 0n;
  for (const w of r.wallets) { deposited += w.deposited; const a = r.accepted.get(w.wallet) || 0n; used += a + (a > 0n ? w.deposited - w.usable : 0n) + (back.get(w.wallet) || 0n); }
  assert.equal(used, deposited);
});

test("everyone in the pool gets the same price", () => {
  const r = accept(new Map([["a", 2n * S], ["b", 1n * S], ["c", 3n * S]]), { ...cfg, capBps: 300 }, tokensFor);
  const alloc = allocate(tokensFor(r.pooled), r.accepted);
  const price = (w) => Number(r.accepted.get(w)) / Number(alloc.get(w));
  assert.ok(Math.abs(price("a") - price("b")) / price("a") < 1e-6);
  assert.ok(Math.abs(price("a") - price("c")) / price("a") < 1e-6);
});

test("scales the pool down to the maximum raise", () => {
  const deposits = new Map(Array.from({ length: 200 }, (_, i) => [`w${i}`, 1n * S]));
  const r = accept(deposits, { ...cfg, capBps: 300, maxRaise: 50n * S }, tokensFor);
  assert.ok(r.pooled <= 50n * S);
});

test("validates drafts", () => {
  const ok = { name: "Coin", symbol: "COIN", uri: "https://abc.public.blob.vercel-storage.com/metadata/" + "a".repeat(64) + ".json", minutes: 10, capBps: 100 };
  assert.deepEqual(validateDraft(ok), ok);
  assert.throws(() => validateDraft({ ...ok, minutes: 7 }));
  assert.throws(() => validateDraft({ ...ok, symbol: "TOO-LONG!" }));
  assert.throws(() => validateDraft({ ...ok, uri: "https://evil.example/x.json" }));
});

test("fee split: half to contributors by share, rest to liquidity, nothing lost", async () => {
  const { splitFee } = await import("../lib/step/core.mjs");
  const r = splitFee(1_000_001n, new Map([["a", 3n], ["b", 1n], ["c", 0n]]));
  assert.equal(r.shares.get("a"), 375_000n);
  assert.equal(r.shares.get("b"), 125_000n);
  assert.equal(r.shares.has("c"), false);
  assert.equal(r.liquidity + r.shares.get("a") + r.shares.get("b"), 1_000_001n);
  assert.equal(splitFee(500n, new Map()).liquidity, 500n);
});
