// Read-only. Refreshes the pinned Pump / Pump Fee / Mayhem executables and the public input
// accounts used by the isolated LiteSVM tests from finalized mainnet state.
//   node scripts/refresh-upstream.mjs [outDir]      (default: fixtures/upstream)
// Then rerun `npm run test:fork` and update the pins it prints if the program still passes.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { getBase58Decoder } from "@solana/kit";

const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const out = new URL(`file://${process.argv[2] ? new URL(process.argv[2], `file://${process.cwd()}/`).pathname : new URL("../fixtures/upstream/", import.meta.url).pathname}/`);
const PROGRAMS = ["6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ", "MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e"];

async function read(method, params) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30000) });
      const b = await r.json();
      if (!r.ok || b.error) throw Error(b.error?.message || `HTTP ${r.status}`);
      return b.result;
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((ok) => setTimeout(ok, 1500 * (attempt + 1)));
    }
  }
}

if ((await read("getGenesisHash", [])) !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw Error("Wrong Solana cluster.");
mkdirSync(out, { recursive: true });
const pins = {};
for (const program of PROGRAMS) {
  const p = (await read("getAccountInfo", [program, { encoding: "base64", commitment: "finalized" }])).value;
  const programData = getBase58Decoder().decode(Buffer.from(p.data[0], "base64").subarray(4, 36));
  const head = (await read("getAccountInfo", [programData, { encoding: "base64", commitment: "finalized", dataSlice: { offset: 0, length: 0 } }])).value;
  const chunks = [];
  for (let offset = 0; offset < head.space; offset += 1_000_000) {
    const length = Math.min(1_000_000, head.space - offset);
    const part = (await read("getAccountInfo", [programData, { encoding: "base64", commitment: "finalized", dataSlice: { offset, length } }])).value;
    chunks.push(Buffer.from(part.data[0], "base64"));
  }
  const data = Buffer.concat(chunks);
  if (data.length !== head.space || data.readUInt32LE(0) !== 3) throw Error(`Incomplete read of ${program}.`);
  pins[program] = createHash("sha256").update(data.subarray(45)).digest("hex");
  writeFileSync(new URL(`${program}.json.gz`, out), gzipSync(JSON.stringify({ data: [data.toString("base64"), "base64"], owner: head.owner, executable: false, lamports: head.lamports, space: head.space })));
  console.log(program, "slot", String(data.readBigUInt64LE(4)), "code", pins[program]);
}
const previous = JSON.parse(readFileSync(new URL("../fixtures/upstream/accounts.json", import.meta.url)));
const keys = Object.keys(previous.accounts);
const res = await read("getMultipleAccounts", [keys, { encoding: "base64", commitment: "finalized" }]);
const accounts = {};
keys.forEach((k, i) => { const v = res.value[i]; if (v) accounts[k] = { ...v, space: v.space ?? Buffer.from(v.data[0], "base64").length }; else console.log("missing now:", k); });
writeFileSync(new URL("accounts.json", out), JSON.stringify({ ...previous, observedAt: new Date().toISOString().slice(0, 10), slots: [res.context.slot], accounts }));
writeFileSync(new URL("pins.json", out), JSON.stringify(pins, null, 2) + "\n");
console.log("wrote", out.pathname);
