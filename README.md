# STEP

Fair launches on pump.fun. Deposit SOL during a timed window (1–60 minutes,
max 1% of supply per wallet). When the window closes, the coin is created on
pump.fun and bought for everyone in one pooled transaction, so there are no
snipers and no bundles. Tokens are delivered to each depositor with unused SOL
returned.

STEP is the pump.fun creator of every coin it launches. Creator fees are split
**40% to contributors** (by share), **40% to compounding liquidity** after the
coin bonds, and **20% to the platform**.

Built on the Enigma v1 program (`programs/enigma`, compiled artifact in
`releases/v1/enigma.so`). See `programs/enigma/README.md` for the instruction
set and `docs/DEPLOY_ENIGMA_1.md` for deployment.

## Status (2026-11-26)

- Rebranded site and terminal; tests and production build pass.
- The previous mainnet Enigma deployment (`9BGu…F9HN`) had its ProgramData
  closed on 2026-11-05 and can no longer execute. The same reviewed artifact can
  be deployed to a fresh program address from the owner's wallet (`/deploy`),
  then `lib/enigma-deployment.mjs` is updated to the new identity.
- Next: operator-filed launches (STEP as creator) and the 40/40/20 fee worker.

## Run

Node 24. `npm ci --ignore-scripts`, `npm run dev`, `npm test`, `npm run build`.
Set `SOLANA_RPC_URL` to a dedicated mainnet RPC.
