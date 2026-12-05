// Browser Wallet Standard + real loader VM. Ephemeral synthetic funds only.
// Start npm run dev first. No remote RPC or public transaction is used here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { LiteSVM, FailedTransactionMetadata } from "litesvm";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import {
  address,
  lamports,
  getSignatureFromTransaction,
} from "@solana/kit";
import {
  releaseIdentity,
  releaseStageInstructions,
  spendPlan,
  RELEASE_BYTES,
  WRITE_BYTES,
} from "../../lib/release-flow.mjs";
import { verifyReleaseWire } from "../../lib/release-wire.mjs";
import { deployment } from "../../lib/enigma-deployment.mjs";

test(
  "wallet console blocks invalid previews, deploys in the VM and recovers interrupted submission without paying twice",
  { timeout: 180000 },
  async (t) => {
    const base = process.env.ENIGMA_WALLET_TEST_URL || "http://127.0.0.1:3143";
    assert.ok(
      ["localhost", "127.0.0.1"].includes(new URL(base).hostname),
      "Browser test is local only",
    );
    const browser = await chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
      channel: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? undefined : "chrome",
      chromiumSandbox: true,
    });
    try {
      const page = await browser.newPage();
      const svm = new LiteSVM(),
        bank = Keypair.generate(),
        wallet = bank.publicKey.toBase58();
      svm.airdrop(address(wallet), lamports(2_000_000_000n));
      svm.warpToSlot(100n);
      const hash = svm.getSlotHashes()[0];
      function syncSlots() {
        hash.slot = svm.getClock().slot - 1n;
        hash.hash = svm.latestBlockhash();
        svm.setSlotHashes([hash]);
      }
      syncSlots();
      const code = new Uint8Array(
        readFileSync(new URL("../../releases/v2/enigma.so", import.meta.url)),
      );
      const identity = await releaseIdentity(wallet);
      const rent = Object.fromEntries(
        Object.entries({
          program: 36,
          programData: 45 + code.length,
          buffer: 37 + code.length,
          config: 136,
          addressTable: 56 + 32 * 27,
        }).map(([key, size]) => [
          key,
          String(svm.minimumBalanceForRentExemption(BigInt(size))),
        ]),
      );
      const pumpGlobal = { feeRecipient: wallet, buybackFeeRecipients: [] },
        receipts = new Map();
      let invalidPlan = false,
        invalidPreview = true,
        previewPause = null,
        interruptOnce = true,
        signatures = 0,
        sends = 0;
      const account = (key) => {
        const a = svm.getAccount(address(key));
        return a.exists
          ? {
              owner: a.programAddress,
              executable: a.executable,
              lamports: Number(a.lamports),
              space: a.data.length,
              data: [Buffer.from(a.data).toString("base64"), "base64"],
            }
          : null;
      };
      await page.exposeFunction("signIsolatedEnigmaTransaction", (bytes) => {
        const tx = VersionedTransaction.deserialize(new Uint8Array(bytes));
        assert.equal(tx.message.staticAccountKeys[0].toBase58(), wallet);
        tx.sign([bank]);
        signatures++;
        return Array.from(tx.serialize());
      });
      await page.addInitScript(
        ({ wallet, publicKey }) => {
          const account = Object.freeze({
            address: wallet,
            publicKey: new Uint8Array(publicKey),
            chains: ["solana:mainnet"],
            features: ["solana:signTransaction"],
          });
          const listeners = new Set();
          let connected = false;
          const testWallet = {
            version: "1.0.0",
            name: "Enigma VM Wallet",
            icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=",
            chains: ["solana:mainnet"],
            get accounts() {
              return connected ? [account] : [];
            },
            features: {
              "standard:connect": {
                version: "1.0.0",
                connect: async () => {
                  connected = true;
                  return { accounts: [account] };
                },
              },
              "standard:disconnect": {
                version: "1.0.0",
                disconnect: async () => {
                  connected = false;
                  listeners.forEach((f) => f({ accounts: [] }));
                },
              },
              "standard:events": {
                version: "1.0.0",
                on: (event, listener) => {
                  if (event === "change") listeners.add(listener);
                  return () => listeners.delete(listener);
                },
              },
              "solana:signTransaction": {
                version: "1.0.0",
                supportedTransactionVersions: [0, "legacy"],
                signTransaction: async (...inputs) =>
                  Promise.all(
                    inputs.map(async ({ transaction }) => ({
                      signedTransaction: new Uint8Array(
                        await window.signIsolatedEnigmaTransaction(
                          Array.from(transaction),
                        ),
                      ),
                    })),
                  ),
              },
            },
          };
          window.addEventListener("wallet-standard:app-ready", (event) =>
            event.detail.register(testWallet),
          );
          window.dispatchEvent(
            new CustomEvent("wallet-standard:register-wallet", {
              detail: ({ register }) => register(testWallet),
            }),
          );
        },
        { wallet, publicKey: Array.from(bank.publicKey.toBytes()) },
      );
      function simulate(tx) {
        if (invalidPreview)
          return { context: { slot: Number(svm.getClock().slot) }, value: { err: null } };
        svm.withSigverify(false);
        let simulated;
        try {
          simulated = svm.simulateTransaction(tx);
        } finally {
          svm.withSigverify(true);
        }
        if (simulated instanceof FailedTransactionMetadata)
          throw Error(simulated.meta().logs().join("\n"));
        return {
          context: { slot: Number(svm.getClock().slot) },
          value: { err: null, unitsConsumed: Number(simulated.meta().computeUnitsConsumed()) },
        };
      }
      function send(tx) {
        const sent = svm.sendTransaction(tx);
        if (sent instanceof FailedTransactionMetadata)
          throw Error(sent.meta().logs().join("\n"));
        const signature = getSignatureFromTransaction(tx);
        receipts.set(signature, { err: null, confirmationStatus: "finalized" });
        sends++;
        svm.warpToSlot(svm.getClock().slot + 1n);
        syncSlots();
        if (interruptOnce) {
          interruptOnce = false;
          throw Error("Synthetic interrupted response after VM execution");
        }
        return signature;
      }
      async function canonicalTransaction(params, stage) {
        const ixs = await releaseStageInstructions(identity, code, rent, pumpGlobal, stage);
        return verifyReleaseWire(new Uint8Array(Buffer.from(params[0], "base64")), wallet, ixs);
      }
      const rpc = {
        getLatestBlockhash: () => {
          svm.expireBlockhash();
          syncSlots();
          return { value: { blockhash: svm.latestBlockhash(), lastValidBlockHeight: Number(svm.getClock().slot) + 150 } };
        },
        getAccountInfo: (params) => ({ value: account(params[0]) }),
        getFeeForMessage: () => ({ value: 5000 }),
        getSlot: () => Number(svm.getClock().slot),
        getBlockHeight: () => Number(svm.getClock().slot),
        getSignatureStatuses: (params) => ({ value: params[0].map((signature) => receipts.get(signature) || null) }),
        simulateTransaction: async (params, stage) => {
          const tx = await canonicalTransaction(params, stage);
          if (previewPause) {
            previewPause.started.resolve();
            await previewPause.resume.promise;
          }
          return simulate(tx);
        },
        sendTransaction: async (params, stage) => send(await canonicalTransaction(params, stage)),
      };
      // Reject all nonlocal browser network traffic, including any accidental RPC.
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (!["127.0.0.1", "localhost"].includes(url.hostname)) return route.abort();
        if (url.pathname !== "/api/local-release") return route.continue();
        try {
          if (route.request().method() === "GET") {
            assert.equal(url.searchParams.get("wallet"), wallet);
            return route.fulfill({ json: {
              code: Buffer.from(code).toString("base64"), identity, rent, pumpGlobal,
              balance: String(svm.getBalance(address(wallet))), cost: spendPlan(rent),
              cluster: invalidPlan ? "devnet" : "mainnet-beta",
            } });
          }
          const b = route.request().postDataJSON();
          assert.equal(b.wallet, wallet);
          if (!Object.hasOwn(rpc, b.method)) throw Error("Unexpected VM RPC method: " + b.method);
          return route.fulfill({ json: { result: await rpc[b.method](b.params, b.stage) } });
        } catch (e) {
          return route.fulfill({ status: 400, json: { error: String(e.message) } });
        }
      });
      async function connectAndReview() {
        await page.waitForFunction(() => {
          const check = [...document.querySelectorAll("button")].find(
            (b) => b.textContent === "Check deployment inputs",
          );
          return (
            check &&
            (!check.disabled || document.querySelector(".wallet-menu button"))
          );
        });
        if (
          await page
            .getByRole("button", {
              name: "Check deployment inputs",
              exact: true,
            })
            .isDisabled()
        ) {
          await page.locator(".wallet-control").evaluate((element) => { element.open = true; });
          await page
            .getByRole("button", {
              name: "Connect Enigma VM Wallet",
              exact: true,
            })
            .click();
        }
        await page
          .getByRole("button", { name: "Check deployment inputs", exact: true })
          .click();
        await page
          .getByText("Inputs verified. No transaction has been requested.", {
            exact: true,
          })
          .waitFor();
        await page.getByRole("checkbox").check();
      }
      const status = page.getByRole("status"),
        deploy = page.getByRole("button", {
          name: "Deploy or resume reviewed release",
          exact: true,
        });
      await page.goto(base + "/lab/deploy");
      await connectAndReview();
      await page.getByRole("button", { name: "Check deployment inputs", exact: true }).click();
      await status.filter({ hasText: "Inputs verified" }).waitFor();
      assert.equal(await page.getByRole("checkbox").isChecked(), false);
      assert.equal(await deploy.isDisabled(), true);
      invalidPlan = true;
      await page.getByRole("button", { name: "Check deployment inputs", exact: true }).click();
      await status.filter({ hasText: "Wrong deployment network" }).waitFor();
      assert.equal(await deploy.count(), 0, "A failed recheck removes the prior plan");
      assert.equal(signatures, 0);
      invalidPlan = false;
      await connectAndReview();
      await deploy.click();
      await status
        .filter({ hasText: "The transaction preview could not be verified" })
        .waitFor();
      assert.equal(
        signatures,
        0,
        "Malformed simulation never reaches the wallet",
      );
      assert.equal(sends, 0);
      invalidPreview = false;
      previewPause = { started: Promise.withResolvers(), resume: Promise.withResolvers() };
      await deploy.click();
      await previewPause.started.promise;
      await page.locator(".wallet-control").evaluate((element) => { element.open = true; });
      await page.getByRole("button", { name: "Disconnect wallet", exact: true }).click();
      await page.getByRole("button", { name: "Connect Enigma VM Wallet", exact: true }).waitFor();
      previewPause.resume.resolve();
      await status.filter({ hasText: "wallet changed" }).waitFor();
      assert.equal(signatures, 0, "Disconnecting during simulation must not request a stale signature");
      assert.equal(sends, 0);
      previewPause = null;
      await connectAndReview();
      await deploy.click();
      await status.filter({ hasText: "Submission was interrupted" }).waitFor();
      assert.equal(sends, 1);
      await deploy.click();
      await status
        .filter({
          hasText:
            "Deployment, code hash, authority, initialization and address table verified",
        })
        .waitFor({ timeout: 120000 });
      // buffer create, one write per chunk, deploy, initialize, table create and two extends
      const total = Math.ceil(RELEASE_BYTES / WRITE_BYTES) + 5;
      assert.equal(sends, total);
      assert.equal(signatures, sends);
      const balance = svm.getBalance(address(wallet));
      await page.reload();
      await connectAndReview();
      await deploy.click();
      await status
        .filter({
          hasText:
            "Deployment, code hash, authority, initialization and address table verified",
        })
        .waitFor();
      assert.equal(
        sends,
        total,
        "Reload/resume does not request any duplicate payment",
      );
      assert.equal(svm.getBalance(address(wallet)), balance);
      const journal = await page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)),
        "enigma:deployment:" + deployment.codeHash + ":" + wallet,
      );
      assert.equal(journal.receipts.length, total);
      assert.equal(journal.pending, undefined);
      assert.equal(journal.evidence.publicExecutionAccepted, false);
      t.diagnostic(
        JSON.stringify({
          scope: "ISOLATED_BROWSER_WALLET_AND_LOADER",
          publicTransactions: false,
          signatures,
          sends,
          invalidPreviewSignatures: 0,
          reloadExtraPayments: 0,
        }),
      );
    } finally {
      await browser.close();
    }
  },
);
