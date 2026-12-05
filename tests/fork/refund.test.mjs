// Failed-launch refunds and same-transaction cap bypass attempts, executed on the shipped
// artifact in LiteSVM with synthetic funds only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { address } from "@solana/kit";
import { independentFork, pub } from "./independent-harness.mjs";

const DAY = 86_400n;
const setTime = (s, t) => {
  const clock = s.svm.getClock();
  clock.unixTimestamp = BigInt(t);
  s.svm.setClock(clock);
};

test("a window that never launches refunds every backer in full after 24h, and can no longer launch", async () => {
  const s = await independentFork(),
    c = s.client;
  s.execute([s.ix], [s.bank], "file");
  let book = await s.read();
  const amounts = { a: 40_000_000n, b: 25_000_000n };
  const before = {};
  for (const [name, k] of [["a", s.a], ["b", s.b]]) {
    s.execute([await c.commitIx(pub(k), book, amounts[name])], [k], "deposit");
    before[name] = s.svm.getBalance(address(pub(k)));
  }
  book = await s.read();
  const vault = await c.vaultAddress(s.offering);
  const rent0 = s.svm.minimumBalanceForRentExemption(0n);
  assert.equal(s.svm.getBalance(address(vault)), 65_000_000n + 20_000_000n + rent0);

  // Before the delay: closed window, launchable, not refundable.
  setTime(s, book.closesAt);
  s.execute([await c.refundIx(pub(s.attacker), book, pub(s.a))], [s.attacker], "reject refund at close", true);
  setTime(s, BigInt(book.closesAt) + DAY - 1n);
  s.execute([await c.refundIx(pub(s.attacker), book, pub(s.a))], [s.attacker], "reject refund before 24h", true);
  setTime(s, BigInt(book.closesAt) + DAY);

  // Hostile account substitutions are rejected.
  const stolen = await c.refundIx(pub(s.attacker), book, pub(s.a));
  stolen.accounts[5] = { ...stolen.accounts[5], address: address(pub(s.attacker)) };
  s.execute([stolen], [s.attacker], "reject refund to another wallet", true);
  const budget = await c.refundIx(pub(s.attacker), book, pub(s.a));
  budget.accounts[3] = { ...budget.accounts[3], address: address(pub(s.attacker)) };
  s.execute([budget], [s.attacker], "reject creation budget theft", true);
  const otherVault = await c.refundIx(pub(s.attacker), book, pub(s.a));
  otherVault.accounts[2] = { ...otherVault.accounts[2], address: address(pub(s.attacker)) };
  s.execute([otherVault], [s.attacker], "reject substituted vault", true);

  const creatorBefore = s.svm.getBalance(address(pub(s.bank)));
  const positionRent = s.svm.getBalance(address(await c.positionAddress(s.offering, pub(s.a))));
  s.execute([await c.refundIx(pub(s.attacker), book, pub(s.a))], [s.attacker], "refund a");
  assert.equal(s.svm.getBalance(address(pub(s.a))) - before.a, amounts.a + positionRent, "full deposit and position rent back");
  assert.equal(s.svm.getBalance(address(pub(s.bank))) - creatorBefore, 20_000_000n, "unspent creation budget back to creator");
  assert.equal(s.svm.getAccount(address(await c.positionAddress(s.offering, pub(s.a)))).exists, false);
  book = await s.read();
  assert.equal(book.status, "refunding");
  assert.equal(book.raised, String(amounts.b));
  assert.equal(book.backers, 1);

  s.execute([await c.refundIx(pub(s.attacker), book, pub(s.a))], [s.attacker], "reject repeated refund", true);
  s.execute([await c.refundIx(pub(s.attacker), book)], [s.attacker], "reject repeated budget return", true);
  const mint = Keypair.generate();
  const launch = await c.launchIx(pub(s.attacker), pub(mint), { ...book, status: "open" }, s.config, s.pumpGlobal);
  await s.load(launch.accounts.map((a) => a.address));
  s.execute([launch], [s.attacker, mint], "reject launch after refunds began", true);
  s.execute([await c.commitIx(pub(s.attacker), { ...book, status: "open" }, 1_000_000n)], [s.attacker], "reject deposit after refunds began", true);

  s.execute([await c.refundIx(pub(s.b), book, pub(s.b))], [s.b], "self refund b");
  book = await s.read();
  assert.equal(book.raised, "0");
  assert.equal(book.backers, 0);
  assert.equal(s.svm.getBalance(address(vault)), rent0, "vault keeps only its rent-exempt minimum");
});

test("an empty window returns its creation budget; a launched window cannot be refunded", async () => {
  const s = await independentFork(),
    c = s.client;
  s.execute([s.ix], [s.bank], "file");
  let book = await s.read();
  setTime(s, BigInt(book.closesAt) + DAY);
  const creatorBefore = s.svm.getBalance(address(pub(s.bank)));
  s.execute([await c.refundIx(pub(s.attacker), book)], [s.attacker], "return budget of empty window");
  assert.equal(s.svm.getBalance(address(pub(s.bank))) - creatorBefore, 20_000_000n);
  assert.equal((await s.read()).status, "refunding");

  const t = await independentFork();
  t.execute([t.ix], [t.bank], "file");
  book = await t.read();
  t.execute([await t.client.commitIx(pub(t.a), book, 30_000_000n)], [t.a], "deposit");
  book = await t.read();
  setTime(t, book.closesAt);
  const mint = Keypair.generate();
  const launch = await t.client.launchIx(pub(t.attacker), pub(mint), book, t.config, t.pumpGlobal);
  await t.load(launch.accounts.map((a) => a.address));
  t.execute([launch], [t.attacker, mint], "launch");
  book = await t.read();
  setTime(t, BigInt(book.closesAt) + 2n * DAY);
  t.execute([await t.client.refundIx(pub(t.attacker), { ...book, status: "open" }, pub(t.a))], [t.attacker], "reject refund of launched window", true);
});

test("the 1% cap holds across several deposits in one transaction from one wallet", async () => {
  const s = await independentFork(),
    c = s.client;
  s.execute([s.ix], [s.bank], "file");
  const book = await s.read();
  // Find a single deposit that fits under the cap, then try to stack it.
  const capTokens = BigInt(book.walletCap);
  let lo = 1n, hi = 100_000_000_000n;
  // Same no-fee curve as programs/enigma/src/math.rs `sold`.
  const tokensFor = (g) => {
    const vt = BigInt(book.vToken), vq = BigInt(book.vPair), k = vt * vq, den = vq + g;
    return vt - (k / den + (k % den ? 1n : 0n));
  };
  while (lo < hi) { const m = (lo + hi + 1n) / 2n; if (tokensFor(m) <= capTokens) lo = m; else hi = m - 1n; }
  const fits = lo; // largest deposit whose weight is within the cap
  const half = fits / 2n + 1n;
  const two = [await c.commitIx(pub(s.a), book, half), await c.commitIx(pub(s.a), book, half)];
  s.execute(two, [s.a], "reject two stacked deposits over the cap", true);
  assert.equal((await s.read()).raised, "0", "nothing from the rejected transaction persists");
  s.execute([await c.commitIx(pub(s.a), book, half)], [s.a], "one half fits");
  s.execute([await c.commitIx(pub(s.a), book, half)], [s.a], "reject the second half in a later transaction", true);
  const p = await s.position(s.a);
  assert.ok(BigInt(p.weight) <= capTokens);
});
