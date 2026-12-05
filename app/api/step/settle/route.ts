// Advances a closed window: the program's atomic pump.fun create + pooled buy, token delivery,
// or failed-launch refunds. Safe to call repeatedly and concurrently (the program rejects
// duplicates); anyone may call it after the window closes (the window page does).
import { settle } from "@/lib/step/chain.mjs";
import * as store from "@/lib/step/store.mjs";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    const { id } = await req.json();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(id))) throw Error("Invalid window.");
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
    if (!w?.offering || w.status === "done" || Date.now() < w.closesAt + 5_000) continue;
    try { done[id] = (await settle(id, 3)).status; } catch (e: any) { done[id] = "paused: " + String(e?.message).slice(0, 120); }
  }
  return Response.json(done);
}
