# Independent Enigma v1 — October 23, 2026

## Implemented replacement

New Pinocchio Rust program, versioned account state and corresponding Kit client.
No Sequence runtime/backend/address-table dependency. Legacy fixtures and tests
remain separate; no original accounts, claims or liabilities are changed.

- Locked 1–60 whole-minute windows and cumulative 0.1–10% supply wallet caps.
- Offering-specific SOL escrow, checked integer curve weights and budget isolation.
- Atomic official Pump createV2 + buyExactQuoteInV3.
- Actual fill validation, mint/ATA/beneficiary/PDA/owner checks and exact claims.
- Duplicate finalization and duplicate claims rejected by authoritative state.
- Creation budget separate from buying SOL; bounded observed-rent reimbursement
  and unused-budget refund to the creator. No Enigma protocol fee or sweep.
- Original wallet/program-scoped signed-wire recovery, metadata upload, connection
  and trade builders retained.
- UI and docs now describe the independent program and its actual release state.
- Historical Sequence launches never appear as independent Enigma activity.

This reimplements observed mechanics; it is not recovered private source. Deliberate
v1 differences include zero Enigma protocol fee, a 95% minimum no-fee-reference
fill and refunding unused creation budget instead of paying a fixed finalizer
budget. These terms apply only to future v1 offerings, not historical launches.

## Verified locally

- SBF production artifact built: 110,784 bytes, SHA-256
  `99d8cec59e5022b8111df645821412472d8fe24bc534f75930a81adbefde341a`.
- Three Rust unit tests: decreasing curve segments, proportional conservation,
  zero division and checked-overflow rejection.
- Independent LiteSVM tests load actual pinned Pump/Pump Fee/Mayhem programs,
  plus public finalized input-account snapshots. No public transactions.
- Complete cycle: file → two deposits → atomic Pump mint/buy → both claims.
- Received 3,520,918.711316 token units; paid 3,520,918.711315; one raw-unit dust
  remains. These are clearly isolated test values, not public activity.
- Different finalizer from creator: observed setup costs 0.00847852 synthetic SOL,
  unused budget returned to creator, finalizer paid only its network fee.
- Realistic static lookup entries: finalization 952 / 1,232 bytes.
- Reject initialization takeover/reset, invalid duration, missing backer signer,
  zero/late/over-cap deposit, substituted position/vault/beneficiary/token ATA,
  cross-offering vault, early/repeated finalization and repeated claims.
- Test 1-minute, custom 17-minute and 1-hour windows; atomic first-deposit failure
  rolls back the window and transfer, excluding unavoidable network fee.
- Twelve application/recovery tests and TypeScript pass. Vercel production build
  passed for the independent release. Desktop and 390px mobile Create views were
  inspected; the custom 17-minute value and one-hour preset update the review,
  mobile width matches the viewport, and actions stay correctly disabled.
- Solana program autofixer: no findings, no further fix pass required.

The SBF CLI emits an unrecognized-syscall warning for standard symbols; the exact
binary successfully executes those paths in LiteSVM. Public-cluster acceptance
has not been run and is not inferred from this VM result. No independent audit.
GitHub Actions account billing/spend limits prevented prior checks from starting;
local and Vercel results must not be described as a successful GitHub Actions run.

The dependency review also found a nested native bigint-buffer copy that escaped
the existing root replacement. A scoped override now makes SPL layouts resolve
the bounded pure-JavaScript converter. Endian/overflow and actual SPL layout
round-trip tests verify the loaded path; npm audit reports zero vulnerabilities.

## Public deployment remaining

Candidate program `AicdhDHzPx3tyrMarZ77SaDVrixLvNohB9eYaAGdHJFg` is not deployed.
The public manifest stays `built-not-deployed`; production/preview write flags
remain false. Setting a flag alone does not bypass this guard.

Read-only mainnet quote at 2026-10-23 20:18 UTC:

- Program, exact-length ProgramData, config and conservative address-table rent:
  0.571159640 SOL retained.
- Staging buffer: 0.563620920 SOL, temporary/reclaimable in the deployment process.
- Conservative peak including 0.02 SOL network cushion: 1.154780560 SOL.

Quotes change; `npm run release:plan` refreshes them without signing or spending.
A specific deployment spending cap, funded signer and upgrade-authority decision
are still required. After deployment: finalized code/slot/authority verification,
initialize, create a fresh LUT, publish the reviewed manifest, then separately
capped public acceptance before enabling customer actions. No private key needs
to enter chat or the web application.

## Preserved boundaries

User deposits are final/non-refundable. Empty or incompatible pools can strand
funds, including creation budgets. No automatic funded keeper is bundled. Caps
limit addresses rather than humans. Upgrade authority and official Pump program
changes are trust boundaries. Metadata hosting is not immutable storage. These
limitations remain visible in product/operations docs; no audit or funded
mainnet-readiness claim is made.

## Launchpad presentation refinement

Enigma is now explicitly presented as a launchpad, led by “Launch on Enigma.”
The homepage has an original SVG launch-window dial whose presets update the
actual creation form. Discovery is prioritized before activity totals. Header,
empty states, contrast, Create sections, navigation history and social assets
are aligned. Reduced-motion preferences are respected; no animation dependency
or perpetual animation loop was added. Reference notes are in docs/DESIGN.md.

This upgrade changes presentation and UI navigation only. The financial program,
policies, compiled artifact, transaction recovery, deployment manifest and write
pause are unchanged. The existing 12 application tests pass; TypeScript and the
Vercel production build are release checks. Desktop/mobile visual and journey
checks accompany the published interface. A website release does not deploy or
activate the Solana program.

## Pre-funding release preparation and Scope terminal

- Added an initial loader-v3 deployment runner using official loader, System
  and address-table SDK builders. Program and buffer addresses derive from the
  funding wallet plus reviewed-code seeds. No additional keypair or private key
  upload is needed; the funding wallet retains upgrade authority. The old
  candidate remains a placeholder until a wallet-specific release is reviewed.
- Actual isolated loader test uploads all bytes, deploys, initializes, creates
  and extends a fresh table and resumes without further payments. 136 synthetic
  transactions, largest packet 1,112 bytes. No public broadcasts or real funds.
- Read-only upstream preflight checked mainnet genesis and the current Pump,
  Pump Fee and Mayhem executable hashes against the VM fixture pins. Checked
  2026-10-23 21:53 UTC; all matched. Large executables use bounded data slices
  with a header recheck to detect an upgrade during reads.
- `/lab/deploy` and `/api/local-release` are development-only wallet tooling,
  404 in production. They verify canonical stage messages, simulate before
  signing, reject changed messages/extra transfers/priority tips, preserve exact
  signed-wire recovery and reserve a bounded network-fee allowance. They never
  activate customer actions. The console uses the project's own server-side RPC,
  not the shared development read proxy. Wallet approval has not been exercised
  with a funded account and is not presented as public execution evidence.
- The current read-only estimate remains 1.154780560 SOL conservative available
  balance, including temporary buffer rent and a 0.02 SOL fee allowance. Retained
  account deposits total 0.571159640 SOL. Current unreclaimable program/config
  deposits are 0.002174240 SOL, plus actual transaction fees. Recovery of other
  storage requires retained authority and shutdown of the relevant accounts;
  closing the program retires its address. The fee allowance is not a fixed fee.
- Public activation still requires finalized program/code/authority/config/table
  verification, a separately authorized bounded launch/buy/claim acceptance test
  and its receipts. Wallet funding/approval is the remaining external setup;
  funding alone does not establish that the public test has passed.
- Homepage now follows the user's Scope terminal reference: statistics first,
  compact introduction, dense three-stage rows and responsive phone tabs. The
  dial is in Create. Allocation claims and the atomic first-buy gap are explained
  without promising free airdrops, an automatic keeper or elimination of bots.

The compiled financial program and locked economic terms are unchanged. No
mainnet deployment, launch, purchase, transfer or activation occurred in this pass.

The final dependency audit flagged a newly reviewed Zod advisory in Blob's
transitive CLI-config dependency. A scoped override pins its patched 4.6.6
version without replacing the existing Blob API. The final audit/build results
belong to this revision; earlier zero-audit results do not cover later advisories.

## October 24 — header social control and launch status cleanup

Added a coherent SVG X control at the right edge of the terminal, Create,
Portfolio, Docs and Operations headers. ENIGMA_X_URL accepts only a validated
HTTPS X/Twitter profile and publishes the canonical x.com link. The owner supplied @Enigma_markets; it is the default verified-format public
profile, with ENIGMA_X_URL as an optional server-side override.
Phone creation uses an accessible compact plus action so the extra control
fits without losing wallet access.

The reproduced public message was the genuine built-not-deployed status, not a
runtime exception. It is now one compact deployment notice rather than repeated
long explanations above and below the form. Disabled wallet guards remain.
RPC failures now distinguish ordinary data reads, simulation, requests rejected
before submission and unknown broadcast outcomes; a failed balance read no
longer claims a transaction was saved. Original signed-wire recovery is intact.

The existing owner-managed paid Helius RPC was verified on mainnet and configured
server-side for Enigma. The deployed app previously had no SOLANA_RPC_URL and
used the public fallback. Image storage was already configured. No development
proxy or wallet key was copied. Financial writes and the built-not-deployed
manifest remain unchanged.

Fresh read-only preflight on October 24 Toronto verified the artifact and current
Pump/Pump Fee/Mayhem executable hashes. The deployment estimate remains
1.154780560 SOL conservative available balance, including a 0.02 SOL estimated
network allowance and temporary buffer. Retained storage is 0.571159640 SOL;
0.002174240 SOL of program/config deposits has no recovery instruction in this
release. Other storage recovery is conditional on retained authority and account
shutdown, not an immediate or unconditional refund. Public execution has not
been accepted. The X profile is now supplied. The funding-wallet public address is still required;
never put a wallet private key in chat or the hosted frontend.

Twenty application/recovery tests passed. Two full independent-program VM tests
and the real loader-v3 deployment/restart VM test passed. Final build, responsive
screenshots and hosted revision are recorded with this release's delivery. No
mainnet signing, token launch, transfer, trade, program deployment or activation
was performed.

## October 25 deployment-readiness refresh

Re-ran application tests/typecheck, both independent-program VM acceptance tests,
the actual loader-v3 deployment/restart test and the production build. The fresh
read-only mainnet preflight matches the existing artifact and all three pinned
upstream hashes. No upgrade or source-level program change was needed. The
operations page now records the timestamped funding estimate and actual release
stages, so a configuration flag is not confused with deployed execution.
Funding wallet address and user-reviewed deployment remain outstanding.
Public writes stay false. No public mainnet transaction or funding was performed.

## October 26 review and disclaimer cleanup

Removed the repeated homepage/Create and documentation banners. Launch availability
now appears beside the disabled launch action, with deployment details linked.
Material non-refundable deposit terms remain in the exact wallet review and custody
documentation; development fixtures retain their sample-activity label.

Wallet previews now reject missing or malformed simulation evidence, unsafe balance
values and unverified network fees. Exact signed-wire and unknown-outcome recovery
remain unchanged. No program, economics, manifest or activation change was made.

Validation: 22 application tests, two independent-program lifecycle/adversarial VM
tests and one loader-v3 deployment/restart VM test passed; typecheck and production
build passed. Production dependency audit reported zero vulnerabilities. A real
nonfinancial metadata/image upload was publicly readable and created no token.
The read-only mainnet preflight at 2026-10-26T16:56:21.214Z still matches the existing
artifact and pinned upstream executables. No mainnet transaction was signed/sent.

The owner-funded deployment and capped public execution acceptance remain undone.
See MAINNET_ACCEPTANCE.md for the prepared review sequence and cost boundaries.
Public writes and filing stay disabled until the deployed program and acceptance
evidence are verified. Funding wallet public address is the remaining external
input for preparing a concrete deployment review; no wallet key upload is needed.

## October 31 timed-opening refinement

- Added compact 1/3/5/10/15/30/60-minute discovery shortcuts. Each opens Create
  with the actual duration selected, using the same WINDOW_PRESETS as the form.
- Kept the black/ice/cobalt Scope layout and existing wallet recovery. No program,
  artifact, deposit policy, allocation, signing, deployment manifest or pause changed.
- Refreshed the read-only mainnet rent plan; see MAINNET_ACCEPTANCE.md. Sequence's
  former documentation deployment is currently unavailable. No paid test occurred.

Checks: 22 application tests and production build/TypeScript passed. Desktop and
390px phone review verified 60- and 1-minute shortcuts fill the actual creation
input; mobile had no horizontal overflow. The live program remains undeployed
and financial writes stay disabled. No transaction was signed or sent.

## October 31 discovery correction

Removed the homepage duration shortcuts. Window selection stays exclusively in
Create. Discovery now uses Pre-launch / Pre-migration / Post-migration stages.
Pre-launch cards show their actual window and closing countdown; closed windows
show Awaiting launch. Other cards show launch age, curve progress or verified
PumpSwap migration. No migration timestamp is inferred from launch time.
Financial terms, records, program artifacts and pauses remain unchanged.

Validation: 22 application tests and production build/TypeScript passed. Isolated,
explicitly labeled sample-card QA verified closing timers, launch ages, all three
lifecycle stages and mobile tab switching at 390px without overflow. Homepage has
no duration picker; Create retains its bounded 1–60 minute input. No live sample
activity, financial policy or transaction was introduced.

## October 31 — original Enigma 1% virtual curve and post-launch delivery

This is the current release. Earlier hashes, 10% maxima and funding quotes above
are historical. Original `enigma-1` checkpoint `5a43124` remains unchanged; this
revision builds on current original main and does not modify Enigma 2 / Block.

- Rust configuration and the instruction-level hard ceiling now reject wallet
  caps above 100 basis points. Cumulative allocation accounting remains checked
  integer math. Create uses 1%; all 60 whole-minute durations remain supported.
- Current exact artifact: **110,760 bytes**, SHA-256
  `1a55b7329c62cacdc0454f52410b2c02f9c6eb12dce0e0a8984831c73b3dc729`.
  Rebuilt with locked dependencies and SBF platform tools 1.52 / Rust 1.89.
- Added a separately funded, bounded post-launch worker. It constructs only
  canonical original-beneficiary claims, simulates before signing, durably saves
  the exact signed wire before broadcasting, reconciles history/position closure
  and verifies exact recipient token receipts. Buyers need no signature. The
  worker pays account rent and fees; user buying SOL never pays its service gas.
- Per-day aggregate and per-offering debit caps are mandatory. A single pending
  transaction reserves its worst-case debit; finalized costs persist across
  restarts. Unknown outcomes never authorize replacement signing. Cross-midnight
  settlement is charged conservatively to both reservation and settlement days.
  A Linux lock prevents concurrent processes sharing the same durable journal.
- Container initializes its dedicated volume directory, then drops to node.
  The service refuses an unaccepted, unverified or stale public release, and
  rejects using the upgrade authority as its dedicated signer. Default plan
  mode reads no signer and spends nothing.
- Added public `/deploy`, a detailed three-part source guide and automatic-
  delivery operations guide; a read-only delivery queue and wallet-paid fallback;
  improved concise homepage mechanics and the Create cap. Existing lifecycle
  stages, source identity and signed-wire wallet recovery are preserved.
- Local wallet-scoped acceptance is development-only, requires two reviewed
  public addresses and an explicit contribution limit (at most 0.01 SOL), fixes
  one-minute/1% creation and binds later actions to a chosen offering. It requires
  deployed code/authority/config/LUT verification and manual wallet signatures.
  Production ignores this mode. This lets the first funded test run without
  opening the customer site or prematurely enabling automatic service spending.
- The local deployment console now exports finalized descriptor evidence with
  funded acceptance off, rejects incomplete simulation/fee data, and uses its
  displayed current funding envelope instead of the older fixed rent quote.

Validation for this revision: 30 application/recovery/worker/acceptance tests;
five compiled-program VM tests, including all 60 durations, custom-client cap
rejection, two worker-signed deliveries and lost-response recovery, plus the
real loader-v3 deployment/resume test. The loader test used 136 synthetic
transactions, largest 1,112 bytes, and restart made no further payment. Worker
wires were 650 bytes and two deliveries debited 3,037,680 synthetic lamports.
Three native Rust math tests, TypeScript, production build and zero-vulnerability
production dependency audit passed. Desktop 1440px and phone 390px QA verified
creation inputs, the fixed cap, guide commands, no overflow and no page errors.
Production local-deploy page/API return 404. Container build, unprivileged
volume writes, read-only plan and disabled-start behavior are checked separately.
Local results are not a claim that hosted GitHub Actions passed.

Fresh read-only mainnet preflight at 2026-10-31T18:03:25.399Z matched current
Pump/Pump Fee/Mayhem executable pins. Current conservative available deployment
balance is **1.154536720 SOL**, including 0.571037720 SOL retained account rent,
0.563499000 SOL temporary buffer and a 0.02 SOL network allowance. The missing
170-byte beneficiary token account quote is 0.001513840 SOL plus actual fees.
See `ENIGMA_1_RELEASE_PLAN_2026-10-31.json`; quotes must be refreshed before review.

No mainnet transaction was signed or sent, and no public program or funded
acceptance is claimed. The manifest remains built-not-deployed with acceptance
false; public writes remain paused. Deployment wallet/public address, its exact
approved envelope, separate acceptance limits and a dedicated funded delivery
payer/caps remain owner inputs. The finalizer still signs after the window;
this worker only delivers after launch. Deposits remain final with no failed-
launch refund. No independent audit or guaranteed launch outcome is claimed.


## November 4 — current-main deployment review and recovery integration

Actor: Codex. Draft PR #2 is reconciled with main `ee3f8ad`. The current 1%
program, artifact, delivery worker, economic terms and disabled public manifest
remain unchanged. Original `enigma-1` is preserved.

The browser now validates the wallet-derived identity, exact artifact and
recomputed integer rent plan before displaying approval. It clears old approval
when checking inputs again and discards responses for a different wallet. A
wallet disconnect during an awaited simulation is rechecked before requesting
a signature; the existing post-sign wire/wallet check remains.

The older fixed 1.16 SOL threshold is not restored: the current displayed funding
envelope remains the owner's review boundary. Unknown outcomes still reconcile
the original signed wire before any replacement payment. The release acceptance
entrypoint includes the current cap and worker-delivery VM tests. Browser tests
use an isolated synthetic wallet, local RPC and sandboxed installed Chrome.

The dependency install uses the lockfile, disabled lifecycle scripts and a
seven-day minimum release age. An independent review checked registry integrity
and age for all 247 registry versions and matched 373 shipped signing-library
source files to official sources. Executable bundles were not independently
rebuilt; Pump SDK source remains private. This is bounded evidence, not a full
contract or supply-chain audit.

The previous source-build record covered the superseded 10%-maximum artifact.
See BUILD_PROVENANCE.md for the current artifact and the unperformed pinned-
toolchain rebuild. OWNER_DEPLOYMENT.md follows the current two-beneficiary
acceptance and separate worker setup. No public transaction or deployment occurs
as part of this integration.

Verification: 32 application tests, five shipped-artifact VM tests, TypeScript
and production build passed on Node 24.22.1; production npm audit reported zero
vulnerabilities. Offline Trivy found no advisories in 248 npm and 57 Cargo package
records using its cached database. New modules/browser tests pass fallback lint.
The follow-up console refactor removes the 16 inherited lint failures using typed
plans/journals and separate signing, receipt and checkpoint-retry helpers. The
changed console, helper and container tests now pass fallback lint.
The sandboxed Chrome 156 browser rehearsal passed all 136 VM transactions,
with zero signatures for malformed previews or a disconnect during simulation
and zero extra payments after reload. The stale-wallet test reproduced one stale
signature request before the fix and zero afterward. Production local-deploy,
local-visual and release API routes all returned 404. The independent reviewer
confirmed the three fixes on a focused source recheck; no other actionable defect
was found in the changed release logic.

CI no longer runs jobs for draft pull requests or task-branch pushes. The existing
hosted runner is not qualified under the operator's zero-cost policy; collaborator
runner discovery returned 404. Keep the PR draft until an authorized maintainer
verifies an isolated self-hosted runner and acceptance.

### November 4 — deferred credentials and prepared worker hosting

The owner requested finishing preparation while deferring private keys, owned
wallet addresses, the actual program descriptor and X account setup. The existing
Railway workspace now has the separate delivery service and persistent volume
documented in AIRDROP_WORKER.md. Both flags are false; no source or deployment is
running, and no signer, payer or spending caps were supplied. Weiz RPC is securely
configured for the worker and the website's next preview/production deployment.
Existing Blob storage remains configured. No AI integration was added.

Both Linux arm64 and amd64 images built successfully with scripts disabled and the
seven-day npm release-age floor. Two container runtime checks plus a separate
restart read passed on both: unprivileged UID/GID, private writable directory,
exclusive launcher lock, released lock after exit, disabled/unaccepted startup
before signer loading, and persistent data after restart. External networking is
disabled for these tests; no key or real wallet is supplied. The final local
release gate again passed 32 application and five compiled-program tests,
TypeScript, production build and a zero-advisory production npm audit. The browser
rehearsal again passed 136 synthetic transactions. Independent focused review
found no regressions in the follow-up diff.

Read-only Weiz preflight at 2026-11-04 21:08 UTC verified mainnet genesis, the
110,760-byte current artifact and all three pinned upstream program hashes. The
conservative available-balance quote remains 1.154536720 SOL. It is a quote, not
spending approval. No program was deployed, no funded launch was finalized and
no real allocation was delivered. OWNER_DEPLOYMENT.md contains the single list
of deferred inputs and the required acceptance/integration sequence.

## November 4 — deployment funding correction

Actor: Codex. The prior 1.154536720 SOL available-balance estimate double-counted
the upload buffer. Loader-v3 credits buffer lamports to the payer before it
allocates ProgramData. The corrected envelope is max(retained rent, buffer rent)
plus the 0.02 SOL network-fee ceiling: 0.591037720 SOL at the fresh quote.
The 0.571037720 SOL retained estimate is account rent, not a network fee.
Reference: https://github.com/anza-xyz/agave/blob/master/programs/bpf_loader/src/lib.rs
(DeployWithMaxDataLen, buffer credit before ProgramData creation).
User requested skipping repeat automated tests. Artifact remains unchanged.

## November 5 — mainnet program deployment finalized

Actor: Codex (deployment), Claude (record and verification). Program
`9BGuGSqb2m54PmaxX3mVTNtPLU8Ps4bE1cuiY9QkF9HN` is deployed at slot 465500596.
An independent finalized read confirmed: loader-v3 owner, executable, ProgramData
`BXMDCYsJQddNtECXwrJX7ytsU9jWC2xMqyJB7gN6zV1u` code SHA-256 equal to
`releases/v1/enigma.so` (`1a55b733…c729`, zero tail), upgrade authority
`ENGm5zbJA2h6KixiqPZ9CbnCgHviSghWBhNMQfmjDGpx`, config
`9QYpNidWcaC4MWauF2CihsN6umUsNdVgYEBe73G38Gpw` (60–3600 s, 1% cap, operator =
authority) and lookup table `7SHmAo5j7ppEtzYRYxHZP1cEJwtQWMyhtyUPpGBsW16t`
(27 addresses). `readiness()` returns verified with writes off.

| Step | Signature | Slot |
| --- | --- | ---: |
| Deploy reviewed program | `3SXCYrht31sQy1zEpyhxXS3vyjtQn9u9DghXPRn5evGmUX8t85vmqq62wkLKFocvtMUVqmodRoFS4MzHiMKg24Kt` | 465500596 |
| Initialize | `vgHEXeoK9K8e6RSjvKphjeTvjZb3VS2qFSrsq8dJe7Qtep4ZnxnrcvZ8adMWSygVLC5FRHnaYPiqgszniGcmc9Q` | 465500619 |
| Create address table | `2t1EQRTaFZP418sbdET2emiFKMGb2tiVwUWJKnyU9cVSacxF6fKu7MnrBA8dcJL1YbL88PH5FqKgkTvsoayyFJ8S` | 465500643 |
| Extend address table 0 | `2QCcjct2snPkev9cWvWFnDqDFUsX2RZnrutAmZTBdsKjQUfq9Qf78C4GDMd8CGFm4Y6jkTuxwtsBUFAvqyW42MpW` | 465500665 |
| Extend address table 20 | `4TGeNMeaZJpW4HzpKjQpttcEVrUWxAGR9qBjcJekawzhe8CEUdCMdash6jkFfgApCiuD9nUtrf1wPhnc3FJudLsG` | 465500684 |

Full upload receipts stay in the ignored `artifacts/mainnet-release/release-journal.json`.
`executionAccepted` stays false: no funded launch-and-delivery acceptance has run,
so public deposits remain closed.

## December 5 — launch-ready branch

Mainnet read on 2026-12-05: `9BGu…F9HN` is still marked executable but its
ProgramData is closed, so it is retired. Offering 0 (`7yCFkF…`, 0.01 SOL, one
backer) stays open with about 0.0306 SOL in its vault and no instruction that can
release it. Pump and Pump Fee were upgraded since the November pins; the fixtures
and `fixtures/upstream/pins.json` are refreshed and the VM tests pass on the
current code.

- Program v2 (`releases/v2/enigma.so`, `4eceef63…906c`, 114,976 bytes): adds
  `refund`. 24 hours after an unlaunched close, any payer can move the offering
  to refunding, return the creation budget to the creator and return each
  backer's deposit and position rent to that backer. Refunding blocks launch and
  deposits. Reproducible with `npm run program:build`.
- STEP windows now run on the program. Previously deposits went to the operator
  hot wallet with the window and cap checked only by the server. Each window is
  now an operator-filed offering; deposits go to its vault, the wallet signs
  first and the server co-signs only the exact reviewed instructions.
  Settlement (launch, two-per-transaction delivery, refunds) follows chain state,
  journals before broadcast and checks confirmation errors. Operator transactions
  carry a compute-unit price (`STEP_PRIORITY_MICROLAMPORTS`, default 100,000).
- Identity from env: `lib/enigma-deployment.mjs` reads
  `NEXT_PUBLIC_ENIGMA_PROGRAM_ID` and `NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE`;
  ProgramData and PDAs are derived, and readiness compares deployed bytes with
  the artifact. `executionAccepted` is replaced by `ENIGMA_WRITES_ENABLED`.
- `npm run program:deploy` deploys or upgrades (extend, then upgrade) from a
  local keypair, with a dry run by default, a resumable journal and priority fees.
- `/api/health` lists missing settings, operator balance, program verification
  and the live switch. The Railway worker runs a 30-second STEP ticker.
- Tests: refund lifecycle, empty-window budget return, launched windows cannot
  refund, the cap across stacked deposits in one transaction, v1 to v2 upgrade
  at the same address, and the co-sign review.
