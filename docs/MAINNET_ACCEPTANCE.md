# Enigma: funded release and acceptance review

> Superseded on 2026-12-05 for deployment: use [OWNER_DEPLOYMENT.md](OWNER_DEPLOYMENT.md)
> (`npm run program:deploy`, artifact `releases/v2/enigma.so`, identity from env,
> `ENIGMA_WRITES_ENABLED` as the live switch). Kept as history.

No public transaction is authorized by this document. Do not request a private key.

## Current October 31 release

The original notes below are retained as history. They are superseded by the
1%-maximum artifact and current instructions in [DEPLOY_ENIGMA_1.md](DEPLOY_ENIGMA_1.md).
Current binary: **110,760 bytes**, SHA-256
`1a55b7329c62cacdc0454f52410b2c02f9c6eb12dce0e0a8984831c73b3dc729`.
Corrected read-only envelope: **0.591037720 SOL**, including a 0.02 SOL fee
allowance. Loader-v3 recycles the temporary buffer before funding ProgramData;
it must not be counted twice. Refresh before approval. This is not all spent.

### Run the first funded test locally, with production paused

After the owner has reviewed the exact funding and separate acceptance limits:

1. Deploy with `/lab/deploy`, download its descriptor, and review it against
   finalized receipts before installing it in `lib/enigma-deployment.mjs`.
   Keep `executionAccepted: false` and all hosted write/worker flags false.
2. Configure `.env.local` on the owner’s machine with the mainnet RPC and storage.
   Set `ENIGMA_LOCAL_ACCEPTANCE=true`,
   `ENIGMA_ACCEPTANCE_WALLETS=<creator public address>,<second buyer public address>`,
   and `ENIGMA_ACCEPTANCE_MAX_CONTRIBUTION_LAMPORTS=<explicit approved limit>`.
   The per-contribution limit is mandatory and cannot exceed 10,000,000 lamports
   (0.01 SOL). Keep `ENIGMA_ACCEPTANCE_OFFERING` empty initially.
3. Run `npm run dev -- --hostname 127.0.0.1` and open localhost:3143. The mode
   requires verified deployed bytecode, authority, configuration and lookup table.
   It cannot activate a production build. Only listed wallets can prepare/pay
   test actions. Every payment still needs its own exact wallet review/signature.
   The contribution limit is not an aggregate test-spending authorization.
4. Create exactly one one-minute, 1%-cap test pool with the reviewed initial SOL
   contribution and 0.02 SOL creation budget. Record the offering and signature.
   Stop the server, set `ENIGMA_ACCEPTANCE_OFFERING=<that exact offering address>`,
   and restart. This locks subsequent prepared actions to the selected pool and
   blocks further creation. Connect the second listed wallet and make its capped
   contribution. Do not authorize extra buys to test rejection; use simulation
   and the isolated adversarial suite for failing/over-cap transactions.
5. After the onchain deadline, use the reviewed finalizer wallet to sign the
   atomic launch. Check actual mint/curve identity, tokens received, unused
   creation-budget return and all finalized effects. Direct trading is disabled
   in local acceptance mode.
6. Use “Send next allocation” twice, reviewing each sender debit. It invokes
   the exact canonical delivery instruction used by the automatic worker, with
   tokens and change going only to original buyers. Verify both token balances,
   SOL change, closed positions, and duplicate-delivery rejection. Reconcile
   original signatures after interruptions; never replace an unknown payment.
7. Save finalized receipts and review them. Only then set `executionAccepted:
   true` in the reviewed descriptor, turn off local acceptance, and configure
   the separately funded, explicitly capped worker. Check its read-only plan
   and run it as documented in [AIRDROP_WORKER.md](AIRDROP_WORKER.md). Enable
   public website writes only after this release review and worker setup.

No local wallet key is uploaded; listed addresses are public. The initial
mainnet test uses wallet-paid delivery because the automatic service is blocked
until acceptance. Worker signing, lost-response recovery and exact delivery
receipts have separately passed with the actual compiled program in LiteSVM.
This revision has not performed the funded public test or deployment.

## Earlier prepared artifact (superseded)

Code hash: `99d8cec59e5022b8111df645821412472d8fe24bc534f75930a81adbefde341a`.
The artifact, locked windows/caps and economic policy are unchanged. Current
read-only preflight matches the Pump, Pump Fee and Mayhem program pins on mainnet.

## Funding/deployment review

The public funding-wallet address is the remaining deployment input. Its wallet
retains upgrade authority. Program/buffer addresses derive from that wallet and
the reviewed hash, so a predecessor's candidate must not be deployed blindly.
The local wallet console displays the actual recipient accounts, initial deposit
and maximum observed costs, simulates and then asks the owner to sign. No operator
private key or creator-wallet key needs to be given to the app or this chat.

At the latest check the conservative peak available balance is 1.154780560 SOL,
including a 0.02 SOL network-fee allowance and temporary upload buffer. Refresh
before approving. The retained account deposits are 0.571159640 SOL, of which
0.002174240 SOL has no recovery instruction in this release. Other account rent
can be reclaimed only with retained authority and the relevant shutdown steps;
closing the program retires that program address. Actual network fees are spent.
Funding the wallet is not approval to spend: the owner reviews the concrete plan.

## Separate acceptance request (prepare only)

Suggested test identity: Enigma Check / EGMTEST. Duration: 1 minute. Wallet cap:
50 basis points. Initial pooled contribution: 0.01 SOL. Creation budget: 0.02 SOL,
with observed setup costs reimbursed and the unused part returned to the creator.
Suggested maximum test debits: 0.05 SOL inclusive of account rent and network
fees, separate from program deployment. No extra trade, transfer or operator
sweep is included. Obtain the concrete wallet/program and owner approval first.

1. Verify finalized deployed bytecode, loader state, authority, configuration and
   freshly populated address table against the actual deployment receipts.
2. Enable only a controlled acceptance deployment; the public customer site stays
   paused. Verify metadata/image hosting and the connected wallet identity.
3. Open the one-minute window with the 0.01 SOL initial contribution in the same
   transaction. Record exact reviewed costs and finalized offering/position state.
4. After the onchain close, prepare and simulate atomic Pump create + pooled buy.
   Sign only that exact wire. A missed signature is reconciled before a retry.
5. Verify mint/creator/curve identity, actual token receipt, budget refund, wallet
   cap, account ownership, transaction effects and recorded creation costs.
6. Claim to the original recorded backer. Verify actual token and SOL balances,
   finalized receipt and position closure. Confirm another claim is rejected.
7. Refresh the browser and wallet session. Recover each original signature and
   ensure no repeat payment, incorrect wallet claim or duplicate mint occurs.
8. Publish the exact manifest and receipts only after the checks pass; enable the
   public customer flow then. A deployment or configuration check is not this test.

Enigma v1 has final deposits and no failed-launch refund instruction. This is shown
in the deposit/creation wallet review and linked custody documentation. No
unattended funded finalizer is included: a wallet must finalize after the window.
No independent audit, perfect bot exclusion or guaranteed launch result is claimed.

## October 31 read-only funding refresh

Mainnet genesis and rent were refreshed using the shared development read helper.
Artifact hash and 110,784-byte length still match the reviewed manifest. Peak
available deployment balance remains 1.154780560 SOL, retained rent 0.571159640
SOL, temporary buffer rent 0.563620920 SOL. The 0.02 SOL network cushion is an
estimate. A separate 0.05 SOL acceptance cap gives a combined planning envelope
of 1.204780560 SOL; 1.25 SOL is a rounded wallet-funding allowance, not a quote
that all of it is spent. No signing, deployment, public transaction or activation
was performed. Current upstream executable compatibility must be rechecked before
the owner reviews deployment. Sequence’s old /docs URL returned deployment-not-
found today; this refresh relies on preserved implementation evidence and current
Enigma source, not newly verified Sequence operation.
