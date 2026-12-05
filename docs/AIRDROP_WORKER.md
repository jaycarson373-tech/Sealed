# Enigma’s post-launch delivery worker

## STEP ticker (default)

The container runs `scripts/worker.mjs`. With `STEP_SITE_URL` and `CRON_SECRET`
set, it POSTs `/api/step/fees` with the secret every `STEP_TICK_SECONDS` (default
30). Each call launches closed STEP windows, delivers their tokens, returns refunds
for windows that did not launch, and runs the fee bot. Settlement state lives on
chain, so overlapping or repeated ticks cannot launch, deliver or refund twice.
With `ENIGMA_AIRDROP_ENABLED=true` it also runs the delivery worker described
below. With neither set it idles. Names: `deploy/worker.env.example`.

## Sealed delivery (optional)

This service sends purchased allocations to the original buying wallets. It does
not create tokens, trade, sign for buyers or use buying SOL to pay its gas.
A finalizer must already have completed the atomic Pump.fun launch. No manual
buyer claim is needed when the delivery service is funded and running.

## Railway deployment

Create a **separate** service from this original Enigma repo:

- Dockerfile: `deploy/airdrop.Dockerfile`.
- One replica; persistent volume at `/data`, writable by container user `node`.
- No public domain or HTTP endpoint is required for this worker.
- Start command comes from the Dockerfile; leave Railway's override empty.
- Do not change the Enigma website’s service into this worker.

The container entrypoint initializes ownership of the dedicated journal directory
on a newly mounted volume, then drops to the unprivileged `node` user before
running any service code. The launcher uses Linux `flock --no-fork` to serialize workers sharing the
journal. OS locks release on process exit. Durable signed wires are saved with
fsync before any submission, and the parent directory is synced after rename.
Keep the same `/data` volume and signer through restarts.

### Prepared service — November 4, 2026

Actor: Codex. The existing Railway workspace now has project
[`enigma-delivery`](https://railway.com/project/1ea08b7a-efca-4b85-a37b-2a689d193376),
production environment, service `enigma-airdrop`, and a ready persistent volume
mounted at `/data`. `SOLANA_RPC_URL` is set to the authorized Weiz Helius RPC.
Both write/worker flags are false, the data directory is `/data`, the maximum
per-transaction fee is 10,000 lamports, and `RAILWAY_DOCKERFILE_PATH` selects
`deploy/airdrop.Dockerfile`.

The service is connected to this repository's `main` branch and uses one replica.
While `ENIGMA_AIRDROP_ENABLED` is not
`true`, its startup command stays in idle standby without loading a signer or
contacting RPC. Once enabled, it invokes the existing locked worker and all
deployed-program, acceptance, payer and budget checks still apply. Standby is owned
by the Docker image because new Railway services do not accept `railway.json`.
The signer remains unset. The owner approved the dev/deployer as payer, 100,000,000-lamport daily and per-launch ceilings and a 50,000,000-lamport remaining balance floor. These values do not authorize activation before funded acceptance.
Do not create another service or replace this volume.

### Verify the container before activation

The Dockerfile installs only locked dependencies, with lifecycle scripts disabled
and a seven-day release-age floor. Build it with the architecture used by the host:

```sh
docker build --platform linux/amd64 --file deploy/airdrop.Dockerfile --tag enigma-airdrop:readiness .
```

Then run the existing-image verification:

```sh
npm run test:container
```

This creates and removes its own temporary Docker volume. With external networking
disabled and no keys, it verifies private volume ownership, persistence through a
container restart, the actual launcher's exclusive lock, lock release after exit,
disabled startup, and refusal of an unaccepted release before signer loading.
The RPC fixture serves only the public genesis constant; it cannot sign or send.

Configure worker-only secure Variables, initially disabled:

```dotenv
SOLANA_RPC_URL=<your own mainnet RPC>
ENIGMA_WRITES_ENABLED=false
ENIGMA_AIRDROP_ENABLED=false
ENIGMA_AIRDROP_DATA_DIR=/data
ENIGMA_AIRDROP_PAYER=<reviewed dev/deployer public address>
ENIGMA_AIRDROP_DAILY_CAP_LAMPORTS=100000000
ENIGMA_AIRDROP_MIN_BALANCE_LAMPORTS=50000000
ENIGMA_AIRDROP_LAUNCH_CAP_LAMPORTS=100000000
ENIGMA_AIRDROP_MAX_FEE_LAMPORTS=10000
```

In this worker’s private secret settings, configure **exactly one** signer source:

- `ENIGMA_AIRDROP_KEYPAIR_JSON`: the reviewed payer’s Solana keypair JSON array
  supplied through the host’s secret field; or
- `ENIGMA_AIRDROP_KEYPAIR_PATH`: an existing private mounted keypair file,
  readable only by the worker (`chmod 600`).

The owner chose to reuse the dev/deployer wallet. The signer must exactly match
`ENIGMA_AIRDROP_PAYER`; being the upgrade authority no longer disqualifies it.
Enter that key only in Railway's worker secret settings or its private mounted
file, never in chat, frontend variables, Git, public metadata or logs. The website
has no private-key input. A secret JSON environment value is removed from the
process environment after loading.

This places the program's upgrade-authority key in the worker's trust boundary.
Normal delivery code only signs canonical claims and cannot sweep wallet funds.
A stolen key is not constrained by these application spending limits.

## Cost and enablement

One missing recipient token account currently needs 1,513,840 lamports of rent;
normal network fees are additional. `npm run airdrop:plan` refreshes estimates
for actual outstanding positions without reading a signer. Funds for these
sends must be separate from users’ pool deposits and the creator’s launch budget.
Do not blindly copy a cap: approve it for the intended recipient count and risk.
The daily cap is shared across pools; the per-launch cap persists across restarts.
An explicit positive balance floor is mandatory. The worker reserves recipient
account rent plus fees and checks that balance minus that reservation remains at
or above the floor before simulation, again before signing, and before each new
or repeated broadcast. It pauses without replacing the pending transaction when
that test fails. The floor applies to worker decisions; another signer using the
same wallet can independently spend funds, including after the final RPC check.
There are no default daily or per-launch spending authorizations.

The worker reads the program and lookup table from `NEXT_PUBLIC_ENIGMA_PROGRAM_ID`
and `NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE` and verifies the deployed bytes against the
artifact before it signs anything. Delivery runs only with both
`ENIGMA_WRITES_ENABLED=true` and `ENIGMA_AIRDROP_ENABLED=true` on this worker.
These flags cannot make an undeployed or unverified program executable. No such activation was performed
by the implementation/testing work.

## What it checks

Every queue row must be a real Enigma position owned by the reviewed program,
with its original offering, PDA, beneficiary, positive curve weight and 1%-bound
allocation. Only canonical claim instructions are constructed. The payer signs
one simulated delivery at a time, with no priority tip or arbitrary transfer.
Simulation must succeed with complete evidence and a debit within token-account
rent plus the verified network fee. Explicit budgets are checked before broadcast.

The journal stores the exact signed wire, signature, lifetime, beneficiary,
expected tokens and reserved debit before submission. An unknown outcome only
re-broadcasts that same wire. A finalized receipt must match payer/signature,
credit the exact token amount to the original beneficiary’s ATA and close the
position. Finalized failures stop for review; expired unknown outcomes stop for
historical reconciliation. A closed position with missing history is counted
conservatively against the full reservation and is never paid again.

Do not delete an unknown pending entry or reset spent totals to make the worker
resume. Restore the original journal and reconcile the receipt. If budgets stop
delivery, review costs and approve any additional cap deliberately. Buyers can
still use self-claim; any wallet can use the website’s “Send next allocation”
fallback and review that delivery’s cost in its own wallet.

## Verification

The actual compiled Rust/Pump code runs in LiteSVM: two deposits, launch, both
worker-created signed delivery wires, token receipts, position closure and a
lost-RPC-response restart. All 60 whole-minute windows and above-1% rejection
are tested on chain inside that VM. Unit checks cover shared budgets, expired
unknown signatures, conservative closed-position reconciliation and incorrect
beneficiary/token receipts. These synthetic tests do not establish a funded
public deployment or constitute spending approval.
