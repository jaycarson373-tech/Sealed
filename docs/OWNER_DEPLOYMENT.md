# Owner deployment: Enigma v1

No wallet private key goes into this repository, `.env.local`, Vercel, or chat.
Connect a Solana wallet in your browser; it signs the reviewed transactions.
The same wallet pays for deployment and retains the ability to upgrade the program.

## 1. Prepare the MacBook

Use Node 24. From your Enigma checkout, pull the reviewed changes, then run:

```sh
npm ci --ignore-scripts --min-release-age=7
cp -n .env.example .env.local
```

If `.env.local` already exists, keep it instead of overwriting it. Set
`SOLANA_RPC_URL` there to your mainnet provider's HTTPS RPC URL. Its API credential
is a server credential, not a wallet private key. Configure `BLOB_READ_WRITE_TOKEN`
from the linked Vercel Blob store for real image/metadata uploads. Neither value
belongs in `NEXT_PUBLIC_*`. Keep `ENIGMA_WRITES_ENABLED=false`.

```sh
npm run check:release
npm run release:preflight -- --wallet YOUR_PUBLIC_SOLANA_ADDRESS
npm run dev
```

The first command runs application tests, the shipped program's real Pump
create/buy/claim lifecycle in LiteSVM, loader deployment/restart, types, production
build and dependency audit. The second performs current read-only mainnet checks
and derives the actual wallet-specific program address. It never signs or sends.
It does not need a Solana CLI installation. A source rebuild additionally needs the pinned SBF toolchain; see
[build provenance](BUILD_PROVENANCE.md) before interpreting a local binary.

For the browser deployment rehearsal, keep `npm run dev` running and use a second
terminal:

```sh
npm run test:wallet
```

This registers an ephemeral test wallet only inside the automated browser and
executes loader transactions in LiteSVM. It checks malformed-preview rejection,
interrupted submission and refresh/reconnect without another payment. It does
not connect your real wallet or send anything to mainnet. The test defaults to installed Google Chrome with Chromium sandboxing enabled.
A reviewed Chromium executable can instead be selected with `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium`.

## 2. Review and deploy with the connected wallet

Open `http://localhost:3143/lab/deploy` on the MacBook. This operator page is
intentionally unavailable on the hosted production site. Connect the same wallet
whose public address you checked, and select **Check deployment inputs**.

The read-only quote, refreshed through Weiz RPC on 2026-11-04, was:

| Item | SOL |
| --- | ---: |
| Conservative available balance, including recycled buffer and fee allowance | 0.591037720 |
| Retained account deposits | 0.571037720 |
| Temporary upload buffer, drained during deployment | 0.563499000 |
| Included maximum network-fee allowance | 0.020000000 |

Refresh the quote immediately before approval. The console validates the exact
wallet, artifact and recomputed rent envelope before displaying approval. This is not a fixed deployment charge: buffer rent is
credited before ProgramData funding and reused; it is not an extra simultaneous
deposit. Actual fees are spent. Program/config deposits of 0.002174240 SOL
have no recovery instruction in this release; other rent recovery requires retained
authority and account shutdown. Closing the program retires its address.

Review the funding wallet, derived program address, artifact hash and costs.
Only then select the approval checkbox and **Deploy or resume reviewed release**.
Expect approximately 136 small transactions; the 110,760-byte program upload
accounts for most of them. Each stage simulates before requesting a wallet
signature. The console initializes the config and a fresh lookup table after
verifying the deployed bytecode, loader state, slot and authority.

If interrupted, use the same browser profile, wallet and checkout, then recheck
and resume. Keep browser storage: it contains the release journal and original
signed transactions. An unknown outcome must be reconciled before another payment;
do not clear storage to force a retry. Neither funding nor clicking the review
checkbox authorizes the assistant to broadcast transactions for you.

## 3. Verify deployment before a launch test

Deployment completion is not a successful token launch. Preserve the wallet's
transaction signatures and the console's verified program, ProgramData, config,
lookup table, authority, slot and code hash. The intended program in the built-not-deployed manifest now derives from the
selected dev wallet and exact artifact. It is still not proof of deployment.

Review those actual onchain values before preparing a deployment manifest update.
Keep customer-facing writes disabled. The reviewed program must be selected in
a controlled acceptance instance before requesting its first create transaction;
changing only `ENIGMA_WRITES_ENABLED` cannot activate the placeholder manifest.

Use the current two-beneficiary, one-minute 1%-cap procedure in
[MAINNET_ACCEPTANCE.md](MAINNET_ACCEPTANCE.md), with separately approved wallets
and spending limits. Verify the atomic launch, both original beneficiaries' token
and SOL receipts, closed positions, and reload/recovery without duplicate payment.
Prepare the separately funded delivery worker using
[AIRDROP_WORKER.md](AIRDROP_WORKER.md); it remains disabled until funded acceptance
and the release review are complete.

Customer actions open only after those funded checks pass. Enigma's deposits are
final and there is no failed-launch refund instruction or unattended funded
finalizer. These are current product limitations, not checks that a build can prove
away. No independent security audit or public funded execution is claimed.

## 4. Deferred setup checklist

The owner deferred keys, owned wallet addresses, the final program address and X
account setup on November 4. No placeholder was treated as a deployed program.
The Railway service and volume are prepared as recorded in AIRDROP_WORKER.md.
Its RPC and reviewed payer/caps/floor are configured; its signer remains unset and activation remains off.
The website already has Blob storage and its sensitive mainnet RPC setting.
No AI integration is required, so no OpenRouter credential is needed.

| Supply or complete later | Where it belongs |
| --- | --- |
| Deployment/funding wallet and retained upgrade authority, funded balance, exact approved deployment limit | Connect that wallet in the local release console. Refresh the quote before approval; do not upload its key. |
| Creator, second acceptance buyer, and finalizer wallet selection; per-contribution and aggregate test limits | Local acceptance settings described in MAINNET_ACCEPTANCE.md. Finalization requires a wallet signature. |
| Actual program/ProgramData/config/lookup-table identities, finalized slot, code hash and authority | Download from successful deployment, verify finalized receipts, then review the descriptor update. Program identity can be derived beforehand; finalized slot, deployed code and lookup-table evidence require actual deployment. |
| Owner-selected dev/deployer as delivery payer and exactly one worker signer source | Railway worker-only `ENIGMA_AIRDROP_PAYER` plus `ENIGMA_AIRDROP_KEYPAIR_JSON` or a private mounted `ENIGMA_AIRDROP_KEYPAIR_PATH`. |
| Daily/per-launch delivery debit limits and minimum remaining balance | Railway `ENIGMA_AIRDROP_DAILY_CAP_LAMPORTS=100000000`, `ENIGMA_AIRDROP_MIN_BALANCE_LAMPORTS=50000000`, and `ENIGMA_AIRDROP_LAUNCH_CAP_LAMPORTS=100000000`. |
| Local metadata storage connection for the funded acceptance run | Owner-managed `BLOB_READ_WRITE_TOKEN` locally; the hosted website already has storage configured. |
| Optional X profile confirmation/replacement | `ENIGMA_X_URL`; the existing default profile was left unchanged. |

A maintainer must also qualify an isolated self-hosted Linux CI runner for draft
PR #2 before it is readied/merged; collaborator runner discovery returns 404.
After integration, connect the reviewed worker source with one replica. Complete
the funded deposit → signed finalization → two-beneficiary delivery acceptance
and review its receipts before activating either website writes or the worker.
