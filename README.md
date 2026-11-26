# IPOCurve Green

Original IPOCurve homepage layout in green, connected to the Enigma launch terminal and backend. See [fork notes](docs/IPO-FORK.md).

40 application tests and TypeScript checks passed. Full production build was blocked by workstation disk exhaustion. No public deployment or funded acceptance was performed. Writes default off.

## Upstream documentation

# Enigma

Independent timed-pool launch program and original branded Solana interface.
Create a 1–60 minute SOL deposit window on a virtual curve, enforce a cumulative
**1% maximum of token supply per wallet**, execute one atomic Pump.fun mint +
pooled first buy, then deliver purchased tokens to the original buying wallets.
A funded delivery worker handles the sends; self-claim remains a fallback.

**What to deploy:** [the three-part guide](docs/DEPLOY_ENIGMA_1.md), also available
at `/deploy`: the Solana program, the website, and a separate delivery service.

## Current release

**Built and locally tested; public deployment inactive.** This release replaces
Sequence's closed program with new Rust source. It does not use that executable,
backend, address table or upgrade authority. No mainnet launch is claimed.

- Independent Pinocchio program: [source](programs/enigma/src/lib.rs).
- Public candidate identity/hash: [manifest](lib/enigma-deployment.mjs).
- Compiled artifact: [Enigma v1](releases/v1/enigma.so).
- Full isolated execution: `npm run test:independent` after SBF build.
- Read-only deployment estimate: `npm run release:plan`.
- Current upstream code checks and rent quote: `npm run release:preflight`.
- Actual isolated loader/deployment/recovery check: `npm run test:release`.

## Interface

Dense original launchboard, wallet-standard connection/disconnect, Launch Lens,
search/watchlist, image/metadata upload, lowercase tickers, capped first deposits,
exact wallet review, SOL curve trades and signature-first recovery. Unknown
outcomes never silently request another payment. Historical Sequence accounts and
synthetic VM transactions are never shown as Enigma activity.

## Development

Node 24 and Solana CLI 3.1.10 / SBF platform tools 1.52.

```sh
npm ci --ignore-scripts --min-release-age=7
cp .env.example .env.local
NO_DNA=1 cargo-build-sbf --manifest-path programs/enigma/Cargo.toml -- --locked --jobs 2
npm run test:independent
npm test
npm run typecheck
npm run build
npm run dev
```

`npm run check:release` verifies the shipped artifact's complete VM lifecycle,
deployment/restart, application tests, types, production build and dependency audit
from a clean checkout, including 1% cap enforcement and worker delivery/recovery.
See [build provenance](docs/BUILD_PROVENANCE.md) for the source-rebuild boundary.
`release:plan` and `release:preflight` read `.env.local` automatically.
See [the owner deployment steps](docs/OWNER_DEPLOYMENT.md) for the wallet-only flow.

Native Rust math tests:
`NO_DNA=1 cargo test --manifest-path programs/enigma/Cargo.toml --features no-entrypoint --lib --locked`.
`test:fork` verifies the independent lifecycle, every 1–60 minute window, the
1% ceiling, worker-driven deliveries and actual loader deployment/recovery.
`test:legacy` retains the separate archival Sequence reference test; it is not
this release’s acceptance evidence.

The frontend runs on port 3143. `ENIGMA_WRITES_ENABLED=false` is preserved.
Development filesystem caching is disabled to avoid filling this shared
workstation's disk; production compilation and runtime are unchanged.
A public deployment must pass manifest/code/config/address-table review before
activation. The app needs no user wallet private key. Production RPC and Blob
credentials remain server-only; the shared development RPC is not deployed.

Local development includes `/lab/deploy`, a wallet-controlled initial release
console, and `/lab/visual`, an explicitly labeled synthetic discovery fixture.
Both pages and the local release RPC endpoint are 404 in production. The funding
wallet remains upgrade authority; program and buffer addresses derive from that
wallet and the reviewed code hash, with no second signer secret. The console
does not activate the public site or authorize a token launch/trade test.

The original `enigma-1` checkpoint at `5a43124` remains unchanged. This revision
builds on the current original Enigma main branch, including the latest
creation-window and lifecycle copy refinements. Enigma 2 / Block is separate.

## Policy boundaries

No added Enigma fee. Deposits are final; dependency failures can strand funds.
The 0.02 SOL creation budget is separate from buying SOL; unused budget returns
to the creator, and observed setup costs are reimbursed to the finalizer.
Per-wallet caps do not establish human uniqueness. Upgrade authority and Pump
program dependencies remain explicit trust boundaries. No audit is claimed.

See [release notes](docs/RELEASE.md), [program reference](programs/enigma/README.md)
and [design references](docs/DESIGN.md).
