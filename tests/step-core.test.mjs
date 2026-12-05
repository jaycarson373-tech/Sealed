import { test } from "node:test";
import assert from "node:assert/strict";
import { validateDraft, headroom, sold, phase, splitFee, REFUND_DELAY_MS } from "../lib/step/core.mjs";
// Pump initial virtual reserves and a 1% cap, as the program snapshots them at filing.
const book = (over = {}) => ({ status: "open", raised: "0", totalWeight: "0", vToken: "1073000000000000", vPair: "30000000000", curveSupply: "793100000000000", walletCap: "10000000000000", closesAt: 2_000_000_000, ...over });

test("validates drafts: windows, caps up to the program's 1% and hosted metadata only", () => {
  const ok = { name: "Coin", symbol: "COIN", uri: "https://abc.public.blob.vercel-storage.com/metadata/" + "a".repeat(64) + ".json", minutes: 10, capBps: 100 };
  assert.deepEqual(validateDraft(ok), ok);
  assert.equal(validateDraft({ ...ok, capBps: 50 }).capBps, 50);
  assert.throws(() => validateDraft({ ...ok, capBps: 200 }));
  assert.throws(() => validateDraft({ ...ok, capBps: 300 }));
  assert.throws(() => validateDraft({ ...ok, minutes: 7 }));
  assert.throws(() => validateDraft({ ...ok, symbol: "TOO-LONG!" }));
  assert.throws(() => validateDraft({ ...ok, uri: "https://evil.example/x.json" }));
});

test("headroom is the largest deposit the program's cap check accepts", () => {
  const b = book();
  const room = headroom(b, null);
  const cap = BigInt(b.walletCap);
  assert.ok(room > 0n);
  assert.ok(sold(room, b.vToken, b.vPair) <= cap, "room fits");
  assert.ok(sold(room + 1n, b.vToken, b.vPair) > cap, "one more lamport does not");
  // After a first deposit, the same wallet's remaining room shrinks by exactly what it used.
  const first = room / 2n, w = sold(first, b.vToken, b.vPair);
  const after = book({ raised: String(first), totalWeight: String(w) });
  const rest = headroom(after, { weight: String(w) });
  assert.ok(w + (sold(first + rest, b.vToken, b.vPair) - w) <= cap);
  assert.ok(w + (sold(first + rest + 1n, b.vToken, b.vPair) - w) > cap);
  assert.equal(headroom(after, { weight: b.walletCap }), 0n);
  // Another wallet deposits later on the curve, so the same token cap costs it more SOL.
  assert.ok(headroom(after, null) > room);
});

test("phases follow the chain: open, launching, refunds only 24h after an unlaunched close", () => {
  const close = 2_000_000_000 * 1000;
  assert.equal(phase(book({ raised: "5" }), close - 1), "open");
  assert.equal(phase(book({ raised: "5" }), close), "launching");
  assert.equal(phase(book({ raised: "5" }), close + REFUND_DELAY_MS - 1), "launching");
  assert.equal(phase(book({ raised: "5" }), close + REFUND_DELAY_MS), "refunding");
  assert.equal(phase(book(), close), "empty");
  assert.equal(phase(book(), close + REFUND_DELAY_MS), "refunding");
  assert.equal(phase(book({ status: "launched" }), close), "delivering");
  assert.equal(phase(book({ status: "refunding" }), close), "refunding");
});

test("fee split: half to contributors by share, rest to liquidity, nothing lost", () => {
  const r = splitFee(1_000_001n, new Map([["a", 3n], ["b", 1n], ["c", 0n]]));
  assert.equal(r.shares.get("a"), 375_000n);
  assert.equal(r.shares.get("b"), 125_000n);
  assert.equal(r.shares.has("c"), false);
  assert.equal(r.liquidity + r.shares.get("a") + r.shares.get("b"), 1_000_001n);
  assert.equal(splitFee(500n, new Map()).liquidity, 500n);
});
