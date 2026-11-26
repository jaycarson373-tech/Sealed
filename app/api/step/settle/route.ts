// Advances a closed window: pooled pump.fun buy, token delivery, refunds. Idempotent and journaled;
// anyone may call it after the window closes (the window page does, until the window is done).
import { settle } from "@/lib/step/chain.mjs";
import * as store from "@/lib/step/store.mjs";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    const { id } = await req.json();
    if (!/^[a-f0-9]{24}$/.test(String(id))) throw Error("Invalid window.");
    const w: any = await settle(String(id), 3);
    return Response.json({ status: w.status, mint: w.mint || null }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    console.error("step settle", e?.message);
    return Response.json({ error: "Settlement is paused for this window. It will resume on the next check." }, { status: 503 });
  }
}
// Scheduled sweep (Vercel Cron / GitHub Actions with CRON_SECRET): settle every closed, unfinished window.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const done: Record<string, string> = {};
  for (const id of await store.ids()) {
    const w: any = await store.get(`window:${id}`);
    if (!w || w.status === "done" || Date.now() < w.closesAt + 20_000) continue;
    try { done[id] = (await settle(id, 3)).status; } catch (e: any) { done[id] = "paused: " + String(e?.message).slice(0, 120); }
  }
  return Response.json(done);
}
