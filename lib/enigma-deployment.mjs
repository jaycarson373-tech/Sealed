// Deployment identity. Nothing here is edited by hand after a deploy:
// - the artifact (hash, size) is fixed by releases/v2/enigma.so and scripts/build-program.sh;
// - the program and lookup-table addresses come from the two public env values that
//   `npm run program:deploy` prints when it finishes (paste them into Vercel);
// - ProgramData, config, upgrade authority and deployed slot are derived or read from chain
//   and checked against the artifact before any wallet action (lib/deployment.mjs).
export const ARTIFACT = Object.freeze({
  path: "releases/v2/enigma.so",
  codeHash: "4eceef63948a21ac424f18531bd8c384903d7f7b481462ca4c0f635c3d79906c",
  codeBytes: 114976,
});
// Stand-in identity for local tests and an unconfigured site. It is never deployed, so
// readiness reports "built-not-deployed" and every wallet action stays closed.
export const UNDEPLOYED_PROGRAM = "AicdhDHzPx3tyrMarZ77SaDVrixLvNohB9eYaAGdHJFg";
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const clean = (v) => {
  const s = String(v || "").trim();
  return BASE58.test(s) ? s : "";
};
// Literal process.env reads so Next inlines the public values into client bundles.
const program = clean(process.env.NEXT_PUBLIC_ENIGMA_PROGRAM_ID);
const lookupTable = clean(process.env.NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE);
export const deployment = Object.freeze({
  status: program && lookupTable ? "deployed" : "built-not-deployed",
  program: program || UNDEPLOYED_PROGRAM,
  lookupTable: lookupTable || null,
  codeHash: ARTIFACT.codeHash,
  codeBytes: ARTIFACT.codeBytes,
  policyVersion: 1,
  maxWalletCapBps: 100,
});
/** The single live switch: server-side ENIGMA_WRITES_ENABLED=true. */
export const writesEnabled = () => process.env.ENIGMA_WRITES_ENABLED === "true";
