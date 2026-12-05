// Preflight for the owner: which settings are missing and whether the chain side verifies.
// Lists names only, never values. Public on purpose; everything it reports is public on chain.
import { readiness } from "@/lib/server.mjs";
import { operatorAddress, connection } from "@/lib/step/chain.mjs";
import { deployment, UNDEPLOYED_PROGRAM } from "@/lib/enigma-deployment.mjs";
import * as store from "@/lib/step/store.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Check = { name: string; ok: boolean; detail: string };

export async function GET() {
  const env = process.env, checks: Check[] = [], missing: string[] = [];
  const need = (name: string, ok: boolean, detail: string) => { checks.push({ name, ok, detail }); if (!ok) missing.push(name); };
  const hasProgram = deployment.program !== UNDEPLOYED_PROGRAM;
  need("NEXT_PUBLIC_ENIGMA_PROGRAM_ID", hasProgram, hasProgram ? deployment.program : "Printed by npm run program:deploy.");
  need("NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE", !!deployment.lookupTable, deployment.lookupTable || "Printed by npm run program:deploy.");
  need("SOLANA_RPC_URL", !!env.SOLANA_RPC_URL?.trim(), env.SOLANA_RPC_URL?.includes("api.mainnet-beta.solana.com") ? "Set, but the public endpoint rate-limits; use a dedicated mainnet RPC." : env.SOLANA_RPC_URL ? "Set." : "Dedicated mainnet RPC URL.");
  need("BLOB_READ_WRITE_TOKEN", !!env.BLOB_READ_WRITE_TOKEN?.trim(), "Linked Vercel Blob store (window records, coin images).");
  need("CRON_SECRET", !!env.CRON_SECRET?.trim(), "Shared with the worker's ticker and Vercel Cron.");
  let operator: string | null = null;
  try { operator = operatorAddress(); } catch { /* reported below */ }
  need("STEP_OPERATOR_PRIVATE_KEY", !!operator, operator ? `Operator ${operator}` : "Operator wallet secret key (base58 or JSON array).");
  if (operator) {
    try {
      const lamports = await connection().getBalance(new (await import("@solana/web3.js")).PublicKey(operator), "confirmed");
      checks.push({ name: "operator balance", ok: lamports >= 100_000_000, detail: `${(lamports / 1e9).toFixed(4)} SOL (keep at least 0.1 SOL for launches and delivery)` });
    } catch { checks.push({ name: "operator balance", ok: false, detail: "Could not read the balance." }); }
  }
  try {
    const r: any = await readiness();
    checks.push({ name: "launch program", ok: !!r.verified && !r.stale, detail: r.verified ? `Verified ${r.program}, slot ${r.deploymentSlot}, upgrade authority ${r.upgradeAuthority}` : r.reason });
  } catch (e: any) { checks.push({ name: "launch program", ok: false, detail: String(e?.message || "Verification failed.").slice(0, 200) }); }
  if (env.BLOB_READ_WRITE_TOKEN) {
    try { await store.ids(); checks.push({ name: "storage", ok: true, detail: "Blob store reachable." }); }
    catch { checks.push({ name: "storage", ok: false, detail: "Blob store not reachable with this token." }); }
  }
  const live = env.ENIGMA_WRITES_ENABLED === "true";
  checks.push({ name: "ENIGMA_WRITES_ENABLED", ok: true, detail: live ? "true: launches and deposits are open." : "Not true: the site is read-only. Set to true to go live." });
  const ready = checks.every((c) => c.ok);
  return Response.json({ ready, live, missing, checks, checkedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
