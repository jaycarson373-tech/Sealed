# STEP

Fair launches on pump.fun. Deposit SOL during a timed window (1–60 minutes,
max 1% of supply per wallet). When the window closes, the coin is created on
pump.fun and bought for everyone in one pooled transaction, so there are no
snipers and no bundles. Tokens are delivered to each depositor with unused SOL
returned. If a window has not launched 24 hours after it closes, every deposit is
refunded in full.

STEP is the pump.fun creator of every coin it launches. Creator fees are split
**50% to contributors** (by share) and **50% to compounding liquidity** after the
coin bonds.

Built on the Enigma program (`programs/enigma`, compiled artifact in
`releases/v2/enigma.so`). Deposits, the window and the per-wallet cap are held and
enforced on chain; each STEP window is an offering filed by the STEP operator.
See `programs/enigma/README.md` for the instruction set.

## Status (2026-12-05)

- Ready to deploy. Owner steps: [docs/OWNER_DEPLOYMENT.md](docs/OWNER_DEPLOYMENT.md).
- `npm run program:deploy` deploys or upgrades the program from the owner's wallet;
  the website reads the printed program ID and lookup table from env.
- `/api/health` lists missing settings and checks the deployed program bytes.
- The previous deployment (`9BGu…F9HN`) is retired (ProgramData closed).

## Run

Node 24. `npm ci --ignore-scripts`, `npm run dev`, `npm test`, `npm run test:fork`,
`npm run build`. Env names per service: `.env.example` (Vercel),
`deploy/worker.env.example` (Railway), `deploy/program.env.example` (deploy CLI).
