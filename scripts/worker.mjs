// Worker service entry (Railway, deploy/airdrop.Dockerfile). Two independent jobs:
//  - STEP ticker: when STEP_SITE_URL and CRON_SECRET are set, asks the site to settle closed
//    windows (launch, delivery, refunds) and run the fee bot every STEP_TICK_SECONDS (default 30).
//    It holds no keys; the site signs with its operator key.
//  - Delivery: the capped, journaled beneficiary delivery service (scripts/airdrop-worker.mjs),
//    only when ENIGMA_AIRDROP_ENABLED=true.
import { spawn } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";

const site = process.env.STEP_SITE_URL?.trim().replace(/\/+$/, "");
const secret = process.env.CRON_SECRET?.trim();
const seconds = Number(process.env.STEP_TICK_SECONDS || 30);
let jobs = 0;

if (site && secret) {
  if (!/^https:\/\//.test(site)) throw Error("STEP_SITE_URL must be the site's https URL.");
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 3600) throw Error("STEP_TICK_SECONDS must be 10–3600.");
  jobs++;
  (async () => {
    console.log(JSON.stringify({ job: "step-ticker", site, everySeconds: seconds }));
    for (;;) {
      try {
        const r = await fetch(`${site}/api/step/fees`, { method: "POST", headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(90_000) });
        const body = (await r.text()).slice(0, 600);
        if (!r.ok || /"paused|error"/.test(body)) console.log(JSON.stringify({ job: "step-ticker", status: r.status, body }));
      } catch (e) {
        console.log(JSON.stringify({ job: "step-ticker", error: String(e?.message || e).slice(0, 200) }));
      }
      await pause(seconds * 1000);
    }
  })();
}

if (process.env.ENIGMA_AIRDROP_ENABLED === "true") {
  jobs++;
  const child = spawn(process.execPath, ["scripts/start-airdrop.mjs"], { stdio: "inherit", env: process.env });
  child.on("exit", (code) => { console.error(JSON.stringify({ job: "delivery", exited: code })); process.exit(code ?? 1); });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
}

if (!jobs) {
  console.log("Worker idle: set STEP_SITE_URL and CRON_SECRET to run the ticker, or ENIGMA_AIRDROP_ENABLED=true for delivery.");
  setInterval(() => {}, 1 << 30);
}
