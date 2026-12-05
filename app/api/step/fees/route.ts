// GET: public fee ledger (?wallet= adds that wallet's owed/paid).
// POST: "tick" — settles closed windows, then runs the fee bot at most every 10 minutes.
// The worker's ticker (scripts/worker.mjs), Vercel Cron and GitHub Actions call it with
// `Authorization: Bearer CRON_SECRET`; anyone may call it without the secret, which settles
// windows too (settlement is idempotent) but never forces a fee run.
import { feeStatus, runFees } from "@/lib/step/fees.mjs";
import { settle } from "@/lib/step/chain.mjs";
import * as store from "@/lib/step/store.mjs";
export const runtime = "nodejs";
export const maxDuration = 60;
const json = (v: unknown, status = 200) => Response.json(v, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const url = new URL(req.url), secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") === `Bearer ${secret}`) return tick(false); // Vercel Cron uses GET
  const wallet = url.searchParams.get("wallet");
  try { return json(await feeStatus(wallet && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet) ? wallet : undefined)); }
  catch { return json({ error: "Fee ledger unavailable." }, 500); }
}

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET, authorized = !!secret && req.headers.get("authorization") === `Bearer ${secret}`;
  return tick(authorized && new URL(req.url).searchParams.get("force") === "1");
}

async function tick(force: boolean) {
  const out: any = { windows: {} };
  try {
    for (const id of (await store.ids()).slice(-200)) {
      const w: any = await store.get(`window:${id}`);
      if (!w?.offering || w.status === "done" || Date.now() < w.closesAt + 5_000) continue;
      try { out.windows[id] = (await settle(id, 2)).status; } catch (e: any) { out.windows[id] = "paused"; console.error("step settle", id, e?.message); }
    }
    out.fees = await runFees({ force });
    return json(out);
  } catch (e: any) {
    console.error("step tick", e?.message);
    return json({ ...out, error: /configured/.test(e?.message) ? e.message : "Fee run paused; it resumes on the next tick." }, 503);
  }
}
