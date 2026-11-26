"use client";
import { useEffect, useRef, useState } from "react";
import {
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  isFullySignedTransaction,
  assertIsTransactionWithinSizeLimit,
  type Instruction,
  type Transaction,
  type TransactionSigner,
} from "@solana/kit";
import WalletButton, { useEnigmaWallet } from "./wallet";
import { deployment } from "@/lib/enigma-deployment.mjs";
import { bytes64, createProtocol } from "@/lib/protocol.mjs";
import {
  runInitialRelease,
  releaseStage,
  inspectBuffer,
  inspectProgram,
  inspectLookup,
  type releaseIdentity,
  type spendPlan,
} from "@/lib/release-flow.mjs";
import { lookupAddresses } from "@/lib/lookup-addresses.mjs";
import { compileReleaseTransaction } from "@/lib/release-wire.mjs";
import {
  validateReleasePlan,
  reviewReleaseSimulation,
} from "@/lib/release-review.mjs";
const display = (v: string) => Number(BigInt(v)) / 1e9;
type ReleaseResult = {
  program: string;
  programData: string;
  slot: string;
  lookupTable: string;
};
type ReleasePlan = {
  identity: Awaited<ReturnType<typeof releaseIdentity>>;
  code: string;
  rent: Record<string, string>;
  cost: ReturnType<typeof spendPlan>;
  balance: string;
  pumpGlobal: { feeRecipient: string; buybackFeeRecipients: string[] };
  result?: ReleaseResult;
};
type Stage = ReturnType<typeof releaseStage>;
type Pending = { signature: string; wire: string; lastValid: string; label: string; stage: Stage };
type Journal = {
  scope?: string;
  networkReserved?: string;
  lookupTable?: string;
  pending?: Pending;
  receipts?: { signature: string; label: string; state: string }[];
};
type Status = { err: unknown; confirmationStatus: string } | null;
const CONFIRMATION_ATTEMPTS = 60;
const CONFIRMATION_DELAY_MS = 1000;
const CHECKPOINT_ATTEMPTS = 4;
const CHECKPOINT_DELAY_MS = 2000;
const LOOKUP_BATCH_SIZE = 20;
const errorMessage = (error: unknown) => error instanceof Error
  ? error.message : "Deployment stopped safely. The saved journal is retained.";

function loadReleaseJournal(key: string, plan: ReleasePlan): Journal {
  let journal: Journal;
  try {
    journal = JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    throw Error("Saved deployment journal could not be read. Keep it for recovery.");
  }
  if (!journal.scope && BigInt(plan.balance) < BigInt(plan.cost.conservativeBalance))
    throw Error("Fund this connected wallet before beginning deployment.");
  return journal;
}

async function signReviewedRelease(
  signer: TransactionSigner,
  unsigned: ReturnType<typeof compileReleaseTransaction>,
  walletUnchanged: () => boolean,
) {
  if (!walletUnchanged())
    throw Error("Deployment wallet changed. Check the inputs with the original funding wallet again.");
  assertIsTransactionWithinSizeLimit(unsigned);
  let signed: Transaction;
  if ("modifyAndSignTransactions" in signer)
    [signed] = await signer.modifyAndSignTransactions([unsigned]);
  else if ("signTransactions" in signer) {
    const [signatures] = await signer.signTransactions([unsigned]);
    signed = { ...unsigned, signatures: { ...unsigned.signatures, ...signatures } };
  } else
    throw Error("This wallet must support returning a signed transaction for recovery.");
  if (
    !walletUnchanged() ||
    signed.messageBytes.length !== unsigned.messageBytes.length ||
    !signed.messageBytes.every((byte, index) => byte === unsigned.messageBytes[index]) ||
    !isFullySignedTransaction(signed)
  )
    throw Error("The wallet changed the reviewed deployment transaction. Nothing was sent.");
  return signed;
}

async function awaitCheckpoint(run: () => Promise<ReleaseResult>, waiting: () => void) {
  for (let attempt = 0; attempt < CHECKPOINT_ATTEMPTS; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt === CHECKPOINT_ATTEMPTS - 1 || !/next finalized slot|warming up/.test(errorMessage(error)))
        throw error;
      waiting();
      await new Promise((resolve) => setTimeout(resolve, CHECKPOINT_DELAY_MS));
    }
  }
  throw Error("Deployment checkpoint could not be verified. Resume the saved release.");
}

export default function ReleaseConsole() {
  const { connected } = useEnigmaWallet(),
    wallet = connected?.account.address;
  const current = useRef(wallet);
  useEffect(() => {
    current.current = wallet;
  }, [wallet]);
  const [plan, setPlan] = useState<ReleasePlan | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [approved, setApproved] = useState(false);
  useEffect(() => {
    setPlan(null);
    setApproved(false);
    setMessage("");
  }, [wallet]);
  async function check() {
    if (!wallet) return;
    const who = wallet;
    setBusy(true);
    setPlan(null);
    setApproved(false);
    setMessage("Checking the mainnet deployment inputs…");
    try {
      const r = await fetch("/api/local-release?wallet=" + wallet, {
          cache: "no-store",
        }),
        b = await r.json();
      if (!r.ok) throw Error(b.error);
      await validateReleasePlan(b, who);
      if (current.current !== who) return;
      setPlan(b);
      setMessage("Inputs verified. No transaction has been requested.");
    } catch (e) {
      if (current.current === who) setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    if (!plan || !wallet || !connected) return;
    if (plan.identity.wallet !== wallet || !approved || busy) return;
    if (!connected.signer) return;
    const who = wallet,
      signer = connected.signer,
      activePlan = plan,
      key = "enigma:deployment:" + deployment.codeHash + ":" + who;
    let journal: Journal;
    try {
      journal = loadReleaseJournal(key, plan);
    } catch (error) {
      setMessage(errorMessage(error));
      return;
    }
    setBusy(true);
    const save = async (j: Journal) => localStorage.setItem(key, JSON.stringify(j));
    const call = async <T,>(method: string, params: unknown[], stage?: Stage): Promise<T> => {
      const r = await fetch("/api/local-release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: who, method, params, stage }),
      });
      const b: { error?: string; result: T } = await r.json();
      if (!r.ok || b.error)
        throw Error(b.error || "Deployment RPC is refreshing.");
      return b.result;
    };
    const readAccount = async (a: string) =>
      (
        await call<{ value: unknown }>("getAccountInfo", [
          a,
          { encoding: "base64", commitment: "finalized" },
        ])
      ).value;
    const code = bytes64(plan.code),
      id = plan.identity;
    async function effect(p: Pending) {
      const s = p.stage,
        c = createProtocol(id.program);
      try {
        if (s.kind === "buffer")
          return inspectBuffer(await readAccount(id.buffer), id, code).exists;
        if (s.kind === "write")
          return !inspectBuffer(
            await readAccount(id.buffer),
            id,
            code,
          ).missing.includes(s.offset!);
        if (s.kind === "deploy")
          return !!(await inspectProgram(
            await readAccount(id.program),
            await readAccount(id.programData),
            id,
            code,
          ));
        if (s.kind === "initialize")
          return (
            (await c.decodeConfig(await readAccount(id.config))).operator ===
            who
          );
        if (s.kind.startsWith("lookup-")) {
          const expected = await lookupAddresses(
            id.program,
            id.config,
            activePlan.pumpGlobal,
          );
          const table = inspectLookup(
            await readAccount(journal.lookupTable!),
            who,
            expected,
            false,
          );
          return (
            s.kind === "lookup-create" ||
            table.addresses.length >= Math.min(expected.length, s.offset! + LOOKUP_BATCH_SIZE)
          );
        }
      } catch {}
      return false;
    }
    async function recordReceipt(pending: Pending, state: string) {
      journal.receipts = [
        ...(journal.receipts || []),
        { signature: pending.signature, label: pending.label, state },
      ];
      delete journal.pending;
      await save(journal);
    }
    async function reconcile() {
      const p = journal.pending;
      if (!p) return;
      const status = (
        await call<{ value: Status[] }>("getSignatureStatuses", [
          [p.signature],
          { searchTransactionHistory: true },
        ])
      ).value[0];
      if (status?.err) {
        await recordReceipt(p, "failed");
        throw Error(
          "The signed deployment stage failed. Its receipt is saved. Recheck before resuming.",
        );
      }
      if (status?.confirmationStatus === "finalized" || (await effect(p))) {
        await recordReceipt(p, status?.confirmationStatus === "finalized" ? "finalized" : "effect-verified");
        return;
      }
      const height = await call<number>("getBlockHeight", [
        { commitment: "finalized" },
      ]);
      if (BigInt(height) > BigInt(p.lastValid))
        throw Error(
          "The original outcome is still unknown. Its exact signed transaction is saved; another payment is blocked until reconciliation.",
        );
      // Only replay the identical already-signed wire, never request a replacement.
      await call("sendTransaction", [p.wire], p.stage);
      throw Error(
        "The saved transaction was resubmitted unchanged. Resume after it confirms.",
      );
    }
    const execute = async (label: string, ixs: Instruction[]) => {
      if (current.current !== who)
        throw Error(
          "Deployment wallet changed. Resume with the original funding wallet.",
        );
      await reconcile();
      setMessage(label + " — simulating");
      const stage = releaseStage(label, journal),
        block = (
          await call<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }])
        ).value;
      const unsigned = compileReleaseTransaction(who, ixs, block);
      const fee = (
        await call<{ value: number | null }>("getFeeForMessage", [
          getBase64Decoder().decode(unsigned.messageBytes),
          { commitment: "confirmed" },
        ])
      ).value;
      const wire = getBase64EncodedWireTransaction(unsigned),
        sim = await call("simulateTransaction", [wire], stage);
      const verifiedFee = reviewReleaseSimulation(
        sim,
        fee,
        journal.networkReserved || "0",
      );
      setMessage(label + " — approve in your wallet");
      const signed = await signReviewedRelease(signer, unsigned, () => current.current === who);
      journal.networkReserved = String(
        BigInt(journal.networkReserved || "0") + verifiedFee,
      );
      journal.pending = {
        signature: getSignatureFromTransaction(signed),
        wire: getBase64EncodedWireTransaction(signed),
        lastValid: String(block.lastValidBlockHeight),
        label,
        stage,
      };
      await save(journal);
      setMessage(label + " — awaiting finalized confirmation");
      try {
        await call("sendTransaction", [journal.pending.wire], stage);
      } catch {
        throw Error(
          "Submission was interrupted. Its exact signed transaction is saved; resume to reconcile it.",
        );
      }
      for (let i = 0; i < CONFIRMATION_ATTEMPTS; i++) {
        const s = (
          await call<{ value: Status[] }>("getSignatureStatuses", [
            [journal.pending.signature],
            { searchTransactionHistory: true },
          ])
        ).value[0];
        if (s?.err || s?.confirmationStatus === "finalized") {
          await reconcile();
          return;
        }
        await new Promise((r) => setTimeout(r, CONFIRMATION_DELAY_MS));
      }
      throw Error(
        "Confirmation is still pending. The signed transaction is saved for recovery.",
      );
    };
    try {
      await reconcile();
      const result = await awaitCheckpoint(
        () => runInitialRelease({
            wallet: who,
            code,
            rent: plan.rent,
            pumpGlobal: plan.pumpGlobal,
            readAccount,
            getSlot: () => call<number>("getSlot", [{ commitment: "finalized" }]),
            execute,
            journal,
            save,
        }),
        () => setMessage("Waiting for the finalized deployment checkpoint…"),
      );
      setMessage(
            "Deployment, code hash, authority, initialization and address table verified. Public launches remain paused for the separately capped acceptance test.",
          );
      setPlan({ ...plan, result });
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const result = plan?.result;
  return (
    <>
      <header className="site-header">
        <a className="brand" href="/">
          enigma
        </a>
        <span>Local release console</span>
        <div className="header-actions">
          <WalletButton />
        </div>
      </header>
      <main
        className="docs-body"
        style={{ maxWidth: 900, margin: "40px auto", padding: "0 20px" }}
      >
        <p className="eyebrow">LOCAL OPERATOR TOOL · SOLANA MAINNET</p>
        <h1>Deploy the reviewed release.</h1>
        <p>
          Keys stay in the connected wallet. That same wallet funds the
          deployment and retains upgrade authority. No second operator key,
          Sequence backend or private key upload is required.
        </p>
        <p>
          The program upload uses multiple small transactions. Each stage is
          simulated before wallet approval. Interrupted stages retain their
          exact signed transaction.
        </p>
        <button
          className="button quiet"
          disabled={!wallet || busy}
          onClick={() => void check()}
        >
          Check deployment inputs
        </button>
        {plan && (
          <section>
            <h2>Wallet review</h2>
            <dl>
              <dt>Funding wallet and authority</dt>
              <dd>
                <code>{wallet}</code>
              </dd>
              <dt>Deterministic program address</dt>
              <dd>
                <code>{plan.identity.program}</code>
              </dd>
              <dt>Reviewed code SHA-256</dt>
              <dd style={{ overflowWrap: "anywhere" }}>
                <code>{deployment.codeHash}</code>
              </dd>
              <dt>Conservative balance required</dt>
              <dd>{display(plan.cost.conservativeBalance)} SOL</dd>
              <dt>Retained account deposits</dt>
              <dd>{display(plan.cost.retained)} SOL</dd>
              <dt>Maximum network-fee allowance</dt>
              <dd>0.02 SOL</dd>
              <dt>Current balance</dt>
              <dd>{display(plan.balance)} SOL</dd>
            </dl>
            <label
              style={{
                display: "flex",
                gap: 10,
                alignItems: "start",
                margin: "25px 0",
              }}
            >
              <input
                type="checkbox"
                checked={approved}
                onChange={(e) => setApproved(e.target.checked)}
                disabled={busy}
              />
              I approve preparing this initial deployment with the maximum {display(plan.cost.conservativeBalance).toFixed(9)}
              SOL funding envelope shown above and no more than 0.02 SOL in network fees. My
              wallet remains the upgrade authority. This does not authorize
              token launches or trades.
            </label>
            <button
              className="button primary"
              disabled={!approved || busy || !wallet}
              onClick={() => void run()}
            >
              {busy
                ? "Processing reviewed stage…"
                : "Deploy or resume reviewed release"}
            </button>
          </section>
        )}
        {result && <section><h2>Save the verified deployment descriptor</h2><p>The program is deployed and verified. This file keeps public acceptance off. Review it before replacing <code>lib/enigma-deployment.mjs</code>, then complete the separately capped launch-and-delivery test.</p><button className="button secondary" onClick={()=>{const value={status:"deployed-reviewed",program:result.program,programData:result.programData,slot:result.slot,codeHash:deployment.codeHash,codeBytes:deployment.codeBytes,lookupTable:result.lookupTable,policyVersion:1,maxWalletCapBps:100,upgradeAuthority:wallet,executionAccepted:false};const url=URL.createObjectURL(new Blob(["// Finalized deployment evidence. Funded acceptance remains off.\nexport const deployment = Object.freeze("+JSON.stringify(value,null,2)+");\n"],{type:"text/javascript"}));const a=document.createElement('a');a.href=url;a.download='enigma-deployment.reviewed.mjs';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Download reviewed descriptor</button></section>}
        {message && (
          <p className="protocol-notice" role="status">
            {message}
          </p>
        )}
        <p>
          Publication stays paused. A funded public launch/buy/claim test and
          finalized receipt review must pass before customer actions are
          enabled.
        </p>
      </main>
    </>
  );
}
