// STEP windows API. GET ?id= one window (live on-chain totals, plus ?wallet= that wallet's
// deposit and remaining cap), GET list. POST actions: prepare-create, create, prepare-deposit,
// deposit. The wallet signs every payment; deposits go to the window's program vault.
import { sameOrigin, body } from "@/lib/http.mjs";
import * as store from "@/lib/step/store.mjs";
import { settings } from "@/lib/step/core.mjs";
import { prepareCreate, create, prepareDeposit, deposit, view, sync, operatorAddress } from "@/lib/step/chain.mjs";
export const runtime = "nodejs";
export const maxDuration = 60;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function GET(req: Request) {
  try {
    const url = new URL(req.url), id = url.searchParams.get("id"), wallet = url.searchParams.get("wallet");
    const cfg = settings();
    const info = { operator: (() => { try { return operatorAddress(); } catch { return null; } })(), launchFee: cfg.launchFee.toString(), minDeposit: cfg.minDeposit.toString(), maxDeposit: cfg.maxDeposit.toString(), deliveryFee: cfg.deliveryFee.toString() };
    if (id) {
      if (!WALLET.test(id)) return json({ error: "Window not found." }, 404);
      const w = await store.get(`window:${id}`);
      return w?.offering ? json({ info, window: await view(w, wallet && WALLET.test(wallet) ? wallet : undefined) }) : json({ error: "Window not found." }, 404);
    }
    await sync().catch(() => {});
    const all = (await Promise.all((await store.ids()).slice(-60).map((i) => store.get(`window:${i}`)))).filter((w: any) => w?.offering) as any[];
    all.sort((a, b) => b.createdAt - a.createdAt);
    return json({ info, windows: all.map((w) => ({ id: w.id, name: w.name, symbol: w.symbol, uri: w.uri, status: w.status, opensAt: w.opensAt, closesAt: w.closesAt, capBps: w.capBps, mint: w.mint })) });
  } catch (e: any) {
    return json({ error: /configured/.test(e.message) ? e.message : "Could not load windows." }, 500);
  }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Origin not allowed" }, 403);
  try {
    const b = await body(req);
    const wallet = String(b.wallet || "");
    if (!WALLET.test(wallet)) throw Error("Connect a wallet first.");
    if (b.action === "prepare-create") return json(await prepareCreate(wallet, b.draft));
    if (b.action === "create") return json({ window: await create(wallet, b.draft, String(b.wire), b.nextId === undefined ? "" : String(b.nextId)) });
    if (b.action === "prepare-deposit" || b.action === "deposit") {
      if (!WALLET.test(String(b.id))) throw Error("Window not found.");
      if (!/^\d{1,20}$/.test(String(b.lamports))) throw Error("Enter an amount in SOL.");
      if (b.action === "prepare-deposit") return json({ lamports: String(b.lamports), ...(await prepareDeposit(wallet, String(b.id), BigInt(b.lamports))) });
      return json({ signature: await deposit(wallet, String(b.id), BigInt(b.lamports), String(b.wire)) });
    }
    throw Error("Unknown action.");
  } catch (e: any) {
    const known = /^(Use |Choose |Upload |Connect |Enter |Deposit |This |Window |The |Your |STEP |Unknown |New launch |Launches |Deposits )/.test(e.message);
    if (!known) console.error("step api", e?.message);
    return json({ error: known ? e.message : "Something went wrong. Nothing was charged." }, 400);
  }
}
