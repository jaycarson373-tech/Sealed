import { deployment } from "@/lib/enigma-deployment.mjs";
import { PROGRAM, CODE_HASH } from "@/lib/constants.mjs";
import { programDataAddress } from "@/lib/deployment.mjs";
import {releaseReadiness} from "@/lib/release-readiness.mjs";
import XLink from "@/components/x-link";
import { xProfileUrl } from "@/lib/site-links.mjs";
export default async function Operations() {
  const PROGRAM_DATA = await programDataAddress();
  const deployed = String(deployment.status) === "deployed";
  return (
    <>
      <header className="site-header">
        <a className="brand" href="/">
          <img src="/brand/step.svg" width="29" height="29" alt="" />
          STEP
        </a>
        <nav>
          <a href="/">Explore</a>
          <a href="/docs">Product docs</a>
        </nav>
        <div className="header-actions"><XLink url={xProfileUrl(process.env.ENIGMA_X_URL)} /></div>
      </header>
      <div className="docs-layout">
        <aside className="docs-nav">
          <a href="#availability">Release state</a>
          <a href="#funding">Funding review</a>
          <a href="#protocol">Program</a>
          <a href="#verification">Verification</a>
          <a href="#operations">Operations</a>
        </aside>
        <article className="docs-body">
          <p className="eyebrow">TECHNICAL REFERENCE</p>
          <h1>Protocol & operations</h1>
          <p className="lead">
            An independent escrow program. Public evidence for every release
            stage.
          </p>
          <section id="availability">
            <h2>Release state</h2>
            <p><a href="/deploy">Follow the three-part deployment guide: program, website and token delivery worker.</a></p>
            <p>
              {deployed
                ? "Enigma v1 is deployed on Solana mainnet. The finalized bytecode, upgrade authority, configuration and lookup table match the reviewed release. The first funded launch-and-delivery acceptance remains outstanding."
                : "Enigma v1 is compiled and tested locally against actual Pump.fun program code. It has not been deployed to a public cluster. Wallet actions remain disabled."}
              {" "}Configuration, local execution and public funded acceptance are separate checks.
            </p>
            <p>
              Sequence’s previous program was closed by its authority. Enigma v1
              replaces that dependency; it does not migrate Sequence accounts,
              deposits or claims.
            </p>
          </section>
          <section id="funding"><h2>Prepared for funding review</h2><p>Current mainnet rent check: {releaseReadiness.checkedAt}. The compiled artifact, pinned Pump dependencies, independent launch-and-claim tests and deployment-restart tests passed. {deployed ? "Program deployment is finalized. A funded launch-and-delivery acceptance remains outstanding." : "Public deployment and a funded acceptance launch remain unperformed."}</p><dl><div><dt>Conservative available balance</dt><dd>{(Number(releaseReadiness.conservativeBalance)/1e9).toFixed(9)} SOL</dd></div><div><dt>Retained account deposits</dt><dd>{(Number(releaseReadiness.retained)/1e9).toFixed(9)} SOL</dd></div><div><dt>Temporary upload buffer</dt><dd>{(Number(releaseReadiness.temporaryBuffer)/1e9).toFixed(9)} SOL</dd></div></dl><p>The estimate includes a 0.02 SOL network allowance. Account deposits are not trading purchases. Recovery depends on retained authority and account shutdown; {(Number(releaseReadiness.notReclaimableByCurrentCode)/1e9).toFixed(9)} SOL has no recovery instruction in this release. Network fees are spent.</p><p>The program identity derives from the deploy wallet and reviewed artifact. <code>npm run program:deploy</code> signs locally with that wallet, resumes an interrupted upload, verifies deployed bytecode and initializes a fresh account table. A capped public test follows deployment before enabling public deposits.</p></section>
          <section id="protocol">
            <h2>Independent program</h2>
            <p>
              Source: Pinocchio Rust, version 1. The compiled program checks windows
              from 60 to 3,600 seconds in whole-minute increments. Wallet caps
              have a maximum of 1% of the token supply. Local VM tests execute all 60 windows and reject over-cap instructions. {deployed ? "Mainnet program identity and configuration are verified." : "Mainnet verification is still outstanding."} The program charges no
              Enigma fee.
            </p>
            <p>
              {deployed ? "Deployed program address:" : "Intended program address (not deployed):"} <code>{PROGRAM}</code>
            </p>
            {deployed && <p>Deployment slot and upgrade authority are read from chain and shown in <a href="/api/health">the health check</a>. <a href={`https://explorer.solana.com/address/${PROGRAM}`} target="_blank" rel="noopener noreferrer">View the deployed program</a>.</p>}
            <p>
              Derived ProgramData: <code>{PROGRAM_DATA}</code>
            </p>
            <p>
              Compiled code SHA-256: <code>{CODE_HASH}</code>
            </p>
            <p>
              Initialization requires the actual loader upgrade authority. Its
              only configuration action pauses new windows. It cannot withdraw
              offering funds or change an existing offering’s terms through the
              published v1 instructions. The deployment upgrade authority can
              still replace code; this is an explicit trust boundary.
            </p>
            <p>
              Escrow vaults are isolated by offering. Anyone can finalize after
              close or pay for a claim, but the funds and tokens go only to the
              recorded beneficiaries. Finalization creates the mint and buys
              atomically.
            </p>
          </section>
          <section id="verification">
            <h2>Verification</h2>
            <p>
              The independent program test loads pinned Pump.fun, Pump Fee and
              Mayhem binaries into an isolated Solana VM with synthetic wallets.
              It exercises initialization, deposit caps, timing, atomic
              mint-and-buy, rent reimbursement, beneficiary validation,
              proportional claims and replay rejection. Upstream account
              snapshots are public fixtures, not current market quotes.
            </p>
            <p>
              Local test transactions never appear as live activity or explorer
              receipts. This is not an independent security audit and does not
              establish public mainnet execution.
            </p>
            <p>
              The application checks mainnet genesis, executable owner,
              ProgramData, deployment slot, code hash, configuration and
              address-table state before preparing a transaction. {deployed ? "The reviewed manifest pins the finalized deployment; any unexpected program upgrade pauses wallet actions." : "The manifest is marked built-not-deployed, so an environment flag alone cannot activate it."}
            </p>
          </section>
          <section id="operations">
            <h2>Operations</h2>
            <p>
              Deployment requires a separately authorized spending cap, funded
              wallet, confirmed program deployment, initialization and a new
              address table. The closed Sequence table is not reused. Publish
              the reviewed deployment manifest before enabling wallet actions.
            </p>
            <p>
              A private production RPC remains server-side as{" "}
              <code>SOLANA_RPC_URL</code>. User wallets sign their own reviewed
              transactions; this application does not need user private keys.
              The shared development RPC is not embedded in production.
            </p>
            <p>
              <code>ENIGMA_WRITES_ENABLED</code> remains false. This flag cannot
              override onchain checks or version verification. Exact signed-wire
              recovery stays scoped to both the wallet and program identity.
            </p>
            <p>
              Any wallet can finalize a closed pool. No funded automatic keeper
              is bundled or promised. Deposits and the creation budget cannot be
              withdrawn before finalization; a dependency failure can strand
              them. Small proportional rounding remainders stay in the vault
              with no operator sweep instruction.
            </p>
            <p>
              Uploaded metadata uses content-addressed Vercel Blob URLs and
              remains dependent on that hosting account. It is not immutable
              decentralized storage.
            </p>
          </section>
        </article>
      </div>
    </>
  );
}
