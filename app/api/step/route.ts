// STEP windows API. GET ?id= one window (with live deposits while open), GET list.
// POST actions: prepare-create, create, prepare-deposit, deposit. The wallet signs every payment.
import { sameOrigin, body } from "@/lib/http.mjs";
import * as store from "@/lib/step/store.mjs";
import { settings, validateDraft, MEMO, CREATE_MEMO, totals, sol } from "@/lib/step/core.mjs";
import { paymentTx, sendPayment, createWindow, deposits, draftHash, operatorAddress } from "@/lib/step/chain.mjs";
export const runtime = "nodejs";
export const maxDuration = 60;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function view(w: any) {
  const out: any = { ...w };
  if (w.status === "open") {
    const { deposits: dep } = await deposits(w);
    const t = totals(dep);
    out.live = { raised: [...t.values()].reduce((a, b) => a + b, 0n).toString(), wallets: t.size, deposits: dep.length, byWallet: Object.fromEntries([...t].map(([k, v]) => [k, v.toString()])) };
  }
  return out;
}

export async function GET(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    const cfg = settings();
    const info = { operator: (() => { try { return operatorAddress(); } catch { return null; } })(), launchFee: cfg.launchFee.toString(), minDeposit: cfg.minDeposit.toString(), minRaise: cfg.minRaise.toString(), maxRaise: cfg.maxRaise.toString(), deliveryFee: cfg.deliveryFee.toString() };
    if (id) {
      const w = await store.get(`window:${id}`);
      return w ? json({ info, window: await view(w) }) : json({ error: "Window not found." }, 404);
    }
    const all = (await Promise.all((await store.ids()).slice(-60).map((i) => store.get(`window:${i}`)))).filter(Boolean) as any[];
    all.sort((a, b) => b.createdAt - a.createdAt);
    return json({ info, windows: all.map((w) => ({ id: w.id, name: w.name, symbol: w.symbol, uri: w.uri, status: w.status, opensAt: w.opensAt, closesAt: w.closesAt, capBps: w.capBps, mint: w.mint, pooled: w.result?.pooled })) });
  } catch (e: any) {
    return json({ error: /configured/.test(e.message) ? e.message : "Could not load windows." }, 500);
  }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Origin not allowed" }, 403);
  try {
    const b = await body(req), cfg = settings();
    const wallet = String(b.wallet || "");
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) throw Error("Connect a wallet first.");
    if (b.action === "prepare-create") {
      const terms = validateDraft(b.draft);
      const hash = draftHash({ ...terms, wallet });
      return json({ hash, lamports: cfg.launchFee.toString(), ...(await paymentTx(wallet, cfg.launchFee, CREATE_MEMO(hash))) });
    }
    if (b.action === "create") {
      const terms = validateDraft(b.draft), hash = draftHash({ ...terms, wallet });
      const signature = await sendPayment(String(b.wire), wallet, cfg.launchFee, CREATE_MEMO(hash));
      return json({ window: await createWindow(terms, wallet, signature) });
    }
    if (b.action === "prepare-deposit" || b.action === "deposit") {
      const w: any = await store.get(`window:${String(b.id)}`);
      if (!w) throw Error("Window not found.");
      if (w.status !== "open" || Date.now() > w.closesAt - 5_000) throw Error("This window has closed.");
      if (!/^\d+$/.test(String(b.lamports))) throw Error("Enter an amount in SOL.");
      const lamports = BigInt(b.lamports);
      if (lamports < cfg.minDeposit || lamports > cfg.maxDeposit) throw Error(`Deposit between ${sol(cfg.minDeposit)} and ${sol(cfg.maxDeposit)} SOL.`);
      if (b.action === "prepare-deposit") return json({ lamports: lamports.toString(), ...(await paymentTx(wallet, lamports, MEMO(w.id))) });
      return json({ signature: await sendPayment(String(b.wire), wallet, lamports, MEMO(w.id)) });
    }
    throw Error("Unknown action.");
  } catch (e: any) {
    const known = /^(Use |Choose |Upload |Connect |Enter |Deposit |This |Window |The |Your |STEP |Unknown )/.test(e.message);
    if (!known) console.error("step api", e?.message);
    return json({ error: known ? e.message : "Something went wrong. Nothing was charged." }, 400);
  }
}
