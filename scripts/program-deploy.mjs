// Deploy or upgrade the launch program from the owner's own wallet, in one command.
//
//   npm run program:deploy                       dry run (default): reads mainnet, prints the plan,
//                                                simulates the next transaction, sends nothing
//   npm run program:deploy -- --execute          signs locally with the keypair and sends
//
// Options: --keypair PATH (default ~/.config/solana/id.json; JSON byte array or base58 secret key),
//          --wallet PUBKEY (dry run for an address without its keypair),
//          --rpc URL (default SOLANA_RPC_URL or public mainnet), --priority-fee MICROLAMPORTS.
// The program address derives from the wallet, so the same wallet always deploys and upgrades
// the same program. It stays the upgrade authority. Interrupted runs resume from
// artifacts/program-release/<wallet>.json; rerun the same command.
// When it finishes it prints the two public values the website reads.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import bs58 from "bs58";
import {
  Connection,
  Keypair,
  PublicKey,
  TransactionMessage,
  TransactionInstruction,
  VersionedTransaction,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import { ARTIFACT } from "../lib/enigma-deployment.mjs";
import { assertArtifact, releaseIdentity, runInitialRelease, spendPlan, LOADER } from "../lib/release-flow.mjs";
import { lookupAddresses } from "../lib/lookup-addresses.mjs";
import { PUMP, PUMP_GLOBAL } from "../lib/constants.mjs";
import legacy from "../lib/pump-legacy.cjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const EXECUTE = flag("--execute");
const RPC = opt("--rpc", process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com");
const KEYPAIR = opt("--keypair", process.env.SOLANA_KEYPAIR || `${homedir()}/.config/solana/id.json`);
const PRIORITY = Number(opt("--priority-fee", "20000"));
const MAINNET = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const sol = (l) => (Number(l) / 1e9).toFixed(6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (...m) => console.log(...m);

if (!Number.isInteger(PRIORITY) || PRIORITY < 0 || PRIORITY > 5_000_000) throw Error("--priority-fee must be 0–5,000,000 micro-lamports.");
const WALLET = opt("--wallet", "");
if (EXECUTE && WALLET) throw Error("--execute signs with --keypair; drop --wallet.");
if (!WALLET && !existsSync(KEYPAIR)) throw Error(`No keypair at ${KEYPAIR}. Pass --keypair PATH (a Solana CLI keypair file), or --wallet PUBKEY for a dry run.`);
// Accepts a Solana CLI keypair file (JSON byte array) or a file holding a base58 secret key
// exported from a wallet app.
const readKeypair = (path) => {
  const text = readFileSync(path, "utf8").trim();
  return Keypair.fromSecretKey(text.startsWith("[") ? Uint8Array.from(JSON.parse(text)) : bs58.decode(text));
};
const signer = WALLET ? null : readKeypair(KEYPAIR);
const payer = signer ? signer.publicKey : new PublicKey(WALLET);
const wallet = payer.toBase58();
const connection = new Connection(RPC, "confirmed");
const code = new Uint8Array(readFileSync(new URL(`../${ARTIFACT.path}`, import.meta.url)));
await assertArtifact(code);
if ((await connection.getGenesisHash()) !== MAINNET) throw Error("The RPC is not Solana mainnet.");

// The program's pump.fun CPIs were tested against these exact upstream builds (fixtures/upstream).
// If pump.fun has shipped a new build since, refuse to deploy until the tests are rerun on it.
const pins = JSON.parse(readFileSync(new URL("../fixtures/upstream/pins.json", import.meta.url), "utf8"));
for (const [programId, expected] of Object.entries(pins)) {
  const p = await connection.getAccountInfo(new PublicKey(programId), "finalized");
  const dataKey = new PublicKey(p.data.subarray(4, 36));
  const programData = await connection.getAccountInfo(dataKey, "finalized");
  const hash = createHash("sha256").update(programData.data.subarray(45)).digest("hex");
  if (hash !== expected) {
    say(`pump.fun program ${programId} changed since the tests ran. Run npm run upstream:refresh && npm run test:fork, then commit the new fixtures.`);
    if (EXECUTE) process.exit(1);
  }
}

// Pump global fee recipients go into the launch address table.
const g = await connection.getAccountInfo(new PublicKey(PUMP_GLOBAL), "finalized");
if (!g || g.owner.toBase58() !== PUMP) throw Error("Pump global account could not be verified.");
const global = legacy.pump.PUMP_SDK.decodeGlobal({ ...g, data: g.data });
const pumpGlobal = { feeRecipient: global.feeRecipient.toBase58(), buybackFeeRecipients: global.buybackFeeRecipients.map((k) => k.toBase58()) };

const id = await releaseIdentity(wallet);
const tableSize = (await lookupAddresses(id.program, id.config, pumpGlobal)).length;
const rent = {};
for (const [k, n] of Object.entries({ program: 36, programData: 45 + code.length, buffer: 37 + code.length, config: 136, addressTable: 56 + 32 * tableSize }))
  rent[k] = String(await connection.getMinimumBalanceForRentExemption(n, "finalized"));
const plan = spendPlan(rent);

const journalDir = new URL("../artifacts/program-release/", import.meta.url);
const journalFile = new URL(`${wallet}.json`, journalDir);
const journal = existsSync(journalFile) ? JSON.parse(readFileSync(journalFile, "utf8")) : {};
const save = async (j) => {
  if (!EXECUTE) return;
  mkdirSync(journalDir, { recursive: true });
  const tmp = new URL(`${wallet}.json.tmp`, journalDir);
  writeFileSync(tmp, JSON.stringify(j, null, 2));
  renameSync(tmp, journalFile);
};

const readAccount = async (key) => {
  const a = await connection.getAccountInfo(new PublicKey(key), "confirmed");
  return a ? { owner: a.owner.toBase58(), lamports: String(a.lamports), executable: a.executable, data: [Buffer.from(a.data).toString("base64"), "base64"] } : null;
};
const getSlot = () => connection.getSlot("confirmed");
const toIx = (i) => new TransactionInstruction({
  programId: new PublicKey(i.programAddress),
  keys: i.accounts.map((a) => ({ pubkey: new PublicKey(a.address), isSigner: !!(a.role & 2), isWritable: !!(a.role & 1) })),
  data: Buffer.from(i.data),
});
async function build(ixs, units) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const budget = [ComputeBudgetProgram.setComputeUnitLimit({ units })];
  if (PRIORITY) budget.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY }));
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: [...budget, ...ixs.map(toIx)] }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  if (signer) tx.sign([signer]);
  if (tx.serialize().length > 1232) throw Error("Transaction exceeds the packet size.");
  return { tx, lastValidBlockHeight };
}
async function simulate(label, ixs) {
  const { tx } = await build(ixs, 1_400_000);
  const sim = await connection.simulateTransaction(tx, { sigVerify: !!signer, commitment: "confirmed" });
  if (sim.value.err && !EXECUTE && /AccountNotFound|InsufficientFunds|InvalidAccountForFee/.test(JSON.stringify(sim.value.err))) {
    say(`Next transaction: ${label}. It cannot be simulated until ${wallet} is funded.`);
    throw new DryRunStop();
  }
  if (sim.value.err) throw Error(`${label}: simulation failed ${JSON.stringify(sim.value.err)}\n${(sim.value.logs || []).slice(-6).join("\n")}`);
  return Math.min(1_400_000, Math.ceil((sim.value.unitsConsumed || 200_000) * 1.2) + 2_000);
}
/** Waits for a journaled signature: "ok", "failed" (with err) or "expired". Rebroadcasts while live. */
async function settle(pending) {
  const wire = Buffer.from(pending.wire, "base64");
  for (;;) {
    const s = (await connection.getSignatureStatuses([pending.signature], { searchTransactionHistory: true })).value[0];
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return s.err ? { status: "failed", err: s.err } : { status: "ok" };
    if ((await connection.getBlockHeight("confirmed")) > pending.lastValidBlockHeight) {
      await sleep(4000); // one last look for a late confirmation before calling it expired
      const late = (await connection.getSignatureStatuses([pending.signature], { searchTransactionHistory: true })).value[0];
      if (late?.confirmationStatus === "confirmed" || late?.confirmationStatus === "finalized") return late.err ? { status: "failed", err: late.err } : { status: "ok" };
      return { status: "expired" };
    }
    await connection.sendRawTransaction(wire, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
    await sleep(2500);
  }
}
let sent = 0;
class DryRunStop extends Error {}
async function execute(label, ixs) {
  const units = await simulate(label, ixs);
  if (!EXECUTE) {
    say(`Next transaction: ${label} (simulated OK, ~${units} compute units).`);
    throw new DryRunStop();
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const { tx, lastValidBlockHeight } = await build(ixs, units);
    journal.pending = { label, signature: bs58.encode(tx.signatures[0]), wire: Buffer.from(tx.serialize()).toString("base64"), lastValidBlockHeight };
    await save(journal); // persisted before broadcast
    const r = await settle(journal.pending);
    journal.pending = null;
    await save(journal);
    if (r.status === "ok") {
      sent++;
      say(`  ${String(sent).padStart(3)}  ${label}`);
      return;
    }
    if (r.status === "failed") throw Error(`${label} failed on chain: ${JSON.stringify(r.err)}`);
    say(`  ${label}: expired without landing, retrying`);
  }
  throw Error(`${label} did not land after 4 attempts. Rerun the same command to resume.`);
}

say(`Wallet (pays, keeps upgrade authority): ${wallet}`);
say(`Program address (derived from the wallet): ${id.program}`);
say(`Artifact: ${ARTIFACT.path}, ${code.length} bytes, sha256 ${ARTIFACT.codeHash}`);
const balance = BigInt(await connection.getBalance(payer, "confirmed"));
const existing = await readAccount(id.program);
say(`Balance: ${sol(balance)} SOL. ${existing ? "Program exists: upgrade or resume." : `Fresh deploy needs about ${sol(plan.conservativeBalance)} SOL available (${sol(plan.retained)} stays in program, config and table rent).`}`);

// Reconcile a transaction left in flight by an interrupted run before doing anything else.
if (journal.pending && EXECUTE) {
  const r = await settle(journal.pending);
  say(`Previous run's last transaction (${journal.pending.label}): ${r.status}.`);
  journal.pending = null;
  await save(journal);
}
if (!existing && balance < BigInt(plan.conservativeBalance) && !journal.scope)
  say(`Fund ${wallet} with at least ${sol(BigInt(plan.conservativeBalance) - balance)} more SOL before --execute.`);

let evidence;
for (let pass = 0; ; pass++) {
  try {
    evidence = await runInitialRelease({ wallet, code, rent, pumpGlobal, readAccount, getSlot, execute, journal, save, lookupTable: process.env.NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE?.trim() || undefined });
    break;
  } catch (e) {
    if (e instanceof DryRunStop) {
      say("\nDry run only. Nothing was signed or sent. Add --execute to deploy.");
      say(`After it finishes, set in Vercel:\n  NEXT_PUBLIC_ENIGMA_PROGRAM_ID=${id.program}\n  NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE=<printed at the end of the deploy>`);
      process.exit(0);
    }
    // Loader and address-table warm-up need one more slot; the release is idempotent.
    if (/awaiting its next|warming up/.test(e.message) && pass < 30) { await sleep(2000); continue; }
    throw e;
  }
}
if (!EXECUTE) {
  say("\nDry run: the program is already deployed, current and initialized. Nothing to send.");
} else {
  say(`\nDone. ${sent} transactions sent.`);
}
const out = { network: "mainnet-beta", ...evidence, artifact: ARTIFACT.path, loader: LOADER };
if (EXECUTE) {
  mkdirSync(journalDir, { recursive: true });
  writeFileSync(new URL("evidence.json", journalDir), JSON.stringify(out, null, 2) + "\n");
}
say(`Program ${evidence.program}  ProgramData ${evidence.programData}  slot ${evidence.slot}  authority ${evidence.upgradeAuthority}`);
say(`\nSet these in Vercel (Production), then redeploy the site:\n  NEXT_PUBLIC_ENIGMA_PROGRAM_ID=${evidence.program}\n  NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE=${evidence.lookupTable}`);
