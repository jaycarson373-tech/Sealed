# Owner deployment

Everything except keys, funding and the deploy itself is done in the repository.
The steps below are the whole list, in order. `/api/health` on the website shows
what is still missing at any point.

## 1. Deploy the program from your wallet

On your own machine, Node 24, from a checkout of the `launch-ready` branch:

```sh
npm ci --ignore-scripts
npm run program:deploy -- --keypair /path/to/deploy-wallet.json
```

The key file is either a Solana CLI keypair (`[12,34,...]`) or a base58 secret
key exported from a wallet app, saved as plain text. It never leaves the machine.
Without `--keypair` the command uses `SOLANA_KEYPAIR` or `~/.config/solana/id.json`.
Set `SOLANA_RPC_URL` (in `.env.local` or the shell) to use a private RPC.

This first run is a dry run. It reads mainnet, checks the artifact hash and the
pinned pump.fun programs, prints the program address derived from your wallet and
the SOL needed, and simulates the next transaction. It sends nothing.

Fund the wallet with the amount it prints (about 0.62 SOL on 2026-12-05; about
0.59 SOL of that stays as rent in the program, config and lookup table), then run
the same command with `--execute`:

```sh
npm run program:deploy -- --keypair /path/to/deploy-wallet.json --execute
```

It uploads the program, verifies every deployed byte, initializes the config and
creates the lookup table: about 145 transactions, signed locally and sent with a
priority fee. If it stops, run the same command again; it resumes from
`artifacts/program-release/`. Keep that folder. The wallet stays the upgrade authority, and later runs of the same
command upgrade the same program address in place.

At the end it prints two lines:

```
NEXT_PUBLIC_ENIGMA_PROGRAM_ID=...
NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE=...
```

## 2. Vercel (website)

Paste into Project > Settings > Environment Variables (names in `.env.example`):

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_ENIGMA_PROGRAM_ID` | printed by step 1 |
| `NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE` | printed by step 1 |
| `SOLANA_RPC_URL` | private mainnet RPC URL |
| `BLOB_READ_WRITE_TOKEN` | added by linking a Vercel Blob store |
| `STEP_OPERATOR_PRIVATE_KEY` | base58 secret key of the STEP operator wallet |
| `CRON_SECRET` | any long random string |

Fund the operator wallet with at least 0.1 SOL. It files each window (paid back
by the 0.03 SOL launch fee), sends the launch transaction and delivers tokens.
It never holds deposits; those sit in the program's vault for each window.

Redeploy the site after setting `NEXT_PUBLIC_*` values; they are built in.

## 3. Railway (worker)

The existing service builds `deploy/airdrop.Dockerfile`. Set (names in
`deploy/worker.env.example`):

| Name | Value |
| --- | --- |
| `STEP_SITE_URL` | the website URL |
| `CRON_SECRET` | same value as on Vercel |

It calls the site every 30 seconds to launch closed windows, deliver tokens,
return refunds and run the fee bot. Leave `ENIGMA_AIRDROP_ENABLED` unset.

## 4. Go live

Open `https://<site>/api/health`. When every check passes except the live switch,
set `ENIGMA_WRITES_ENABLED=true` on Vercel and redeploy. To pause, remove it.

## What the program enforces

- Deposits are accepted only while the window is open and launch only after it closes.
- Each wallet's cumulative allocation is capped at the window's wallet cap (at most
  1% of supply) across any number of deposits or instructions.
- The coin is created and bought on pump.fun in one transaction; a second launch is rejected.
- If a window has not launched 24 hours after it closes, any wallet can call `refund`:
  each deposit and its position rent return to the depositor, the creation budget
  returns to the creator, and the window can no longer launch.

The previous deployment (`9BGu…F9HN`) is retired: its ProgramData is closed. Its
one open offering (`7yCFkF…`) holds about 0.03 SOL that no instruction can release.
