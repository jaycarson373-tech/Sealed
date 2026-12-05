# Deploy the original Enigma

> Superseded on 2026-12-05 for deployment: use [OWNER_DEPLOYMENT.md](OWNER_DEPLOYMENT.md)
> (`npm run program:deploy`, artifact `releases/v2/enigma.so`, identity from env,
> `ENIGMA_WRITES_ENABLED` as the live switch). Kept as history.

This is Enigma 1: SOL pools and Pump.fun. The separate Enigma 2 / Block repo is
not part of this deployment. The saved `enigma-1` checkpoint remains unchanged.

## What the launch does

1. A creator locks a whole-minute deposit window, from 1 to 60 minutes.
2. Buyers deposit SOL and receive virtual constant-product curve weights. Earlier
   and later deposits buy different curve segments; no coin exists yet.
3. Each wallet’s cumulative allocation is limited to **1% of total token supply**.
   The Rust program rejects caps above 100 basis points, including custom clients.
4. At the close, deposits stop. A finalizer wallet atomically creates the Pump.fun
   mint and makes the pooled first buy. It still needs a signature; the delivery
   service is not an automatic mint/finalization keeper.
5. The funded delivery service sends actual purchased tokens and unused change
   directly to each recorded buyer. Buyers do not need to sign or claim. The
   position closes, rejecting duplicate delivery. Self-claim and wallet-paid
   permissionless delivery remain available if the service is offline.

## Deploy exactly these three parts

| Part | Deployable | Destination |
| --- | --- | --- |
| Pool, curve, cap, mint/buy, delivery rules | `releases/v1/enigma.so` | Solana mainnet program |
| Create, buy-in, portfolio, wallet review, deployment instructions | This Next.js repo | Original Enigma Vercel project |
| Automatic post-launch token delivery | `deploy/airdrop.Dockerfile` | Separate Railway worker + `/data` volume |

Publishing the website does not deploy the contract or fund the worker.

## 1. Deploy the exact reviewed program

Artifact: `releases/v1/enigma.so`, **110,760 bytes**.
SHA-256: `1a55b7329c62cacdc0454f52410b2c02f9c6eb12dce0e0a8984831c73b3dc729`.
This differs from the preserved earlier 10%-maximum artifact; deploy this reviewed
1%-maximum binary. No public program deployment has been performed by this revision.

Use Node 24 and the provided wallet-owned deployment console:

```sh
npm ci --ignore-scripts --min-release-age=7
npm run release:preflight
npm run dev
```

Open **http://localhost:3143/lab/deploy**. Connect the wallet that will fund the
program and retain upgrade authority. Check inputs, review the displayed actual
program/buffer recipients and funding envelope, then sign each canonical stage.
The program identity derives from this wallet and the exact artifact hash. Do
not deploy the local VM candidate address blindly or supply a seed/private key.

The console uploads all bytes, deploys under loader-v3, verifies code/slot/
authority, initializes the 1–60 minute / 1% configuration, creates the lookup
table and verifies its finalized contents. Resume the same saved journal after
an interruption; do not begin another funded upload for an unknown outcome.

The October 31 fresh read-only plan is in
[ENIGMA_1_RELEASE_PLAN_2026-10-31.json](ENIGMA_1_RELEASE_PLAN_2026-10-31.json):
**0.591037720 SOL conservative available balance**, including retained account
rent 0.571037720 SOL and maximum estimated network allowance 0.02 SOL.
The 0.563499000 SOL temporary buffer is credited to the payer before ProgramData
is funded, so it is not added a second time to the required balance. This is available-balance planning, not permission or
a promise that all of it is spent. Refresh before approval.

Download the console’s reviewed descriptor and review it before replacing
`lib/enigma-deployment.mjs`. Its actual program, programData, slot, authority,
code hash and lookup table must match finalized chain state. Keep
`executionAccepted: false` and `ENIGMA_WRITES_ENABLED=false` at this stage.
The helper may be run with `--wallet PUBLIC_ADDRESS` for a wallet-specific read-only plan.

## 2. Publish the website

Deploy this original repo to its existing Vercel project with Node 24. Set these
server-side values using the provider’s secure settings:

```dotenv
SOLANA_RPC_URL=<your own mainnet RPC>
BLOB_READ_WRITE_TOKEN=<the website metadata storage connection>
ENIGMA_WRITES_ENABLED=false
```

Run `npm run build`; publish the reviewed descriptor with the source. `/deploy`
explains this sequence publicly. `/lab/deploy` and `/api/local-release` are local
development-only and correctly return 404 in production. The new public
`/api/distribution` only reads original-beneficiary delivery records.

## 3. Prepare automatic delivery

Follow [AIRDROP_WORKER.md](AIRDROP_WORKER.md). Use the owner-selected dev/deployer wallet with explicit delivery caps and a
remaining balance floor. It pays recipient token-account rent and fees,
not buying SOL. The fresh 170-byte token-account rent quote is **0.001513840 SOL**
per missing recipient account, plus the actual transaction fee. One delivery is
one canonical transaction. The VM measured 650 bytes; the Solana limit is 1,232.

A read-only plan never loads a signer or sends funds:

```sh
npm run airdrop:plan
```

## 4. Verify the funded round trip, then activate

First run the isolated suite:

```sh
npm test
npm run test:fork
npm run typecheck
npm run build
```

With separately reviewed wallets and exact SOL limits, run a one-minute mainnet
acceptance pool with two beneficiaries using the local procedure in
[MAINNET_ACCEPTANCE.md](MAINNET_ACCEPTANCE.md). A development-only, wallet-scoped
mode allows this test while production and automatic spending remain paused.
Verify cumulative 1% rejection, no late
buy-in, atomic Pump mint/buy, actual beneficiary token balances, leftover SOL,
creation-budget return, closed positions and duplicate-delivery rejection.
Review exact original signatures after interrupted requests; missing historical
status does not authorize a fresh payment.

The first test uses the wallet-reviewed “Send next allocation” fallback for both
deliveries. It executes the same beneficiary-only instruction as the worker,
without prematurely enabling that service. Only after reviewing these finalized receipts should the descriptor record
`executionAccepted: true`, the website enable `ENIGMA_WRITES_ENABLED=true`, and
the funded delivery worker be enabled. Funding alone does not activate anything.
The public site remains paused until this review. No independently audited or
funded-mainnet-ready claim is made by VM tests.

Deposits are final; there is no failed-launch refund or withdrawal instruction.
Pump/config changes can strand funds. Wallet caps apply per address, not unique
people. The retained upgrade authority can replace the program.
