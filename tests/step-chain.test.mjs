// Offline checks of the server's signed-wire review. Synthetic keys only; nothing is sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import bs58 from "bs58";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction, ComputeBudgetProgram } from "@solana/web3.js";

const op = Keypair.generate();
process.env.STEP_OPERATOR_PRIVATE_KEY = bs58.encode(op.secretKey);
const { checkSigned, operatorAddress } = await import("../lib/step/chain.mjs");
const { LIGHTHOUSE } = await import("../lib/constants.mjs");
const user = Keypair.generate();
const program = new PublicKey("AicdhDHzPx3tyrMarZ77SaDVrixLvNohB9eYaAGdHJFg");
const fee = () => SystemProgram.transfer({ fromPubkey: user.publicKey, toPubkey: op.publicKey, lamports: 30_000_000 });
const file = () => new TransactionInstruction({ programId: program, keys: [{ pubkey: op.publicKey, isSigner: true, isWritable: true }, { pubkey: Keypair.generate().publicKey, isSigner: false, isWritable: true }], data: Buffer.from([1, 2, 3]) });
const fileIx = file();
const wire = (ixs, signers = [user], payer = user.publicKey) => {
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: "11111111111111111111111111111111", instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ...ixs] }).compileToLegacyMessage());
  tx.sign(signers);
  return Buffer.from(tx.serialize()).toString("base64");
};
const wallet = user.publicKey.toBase58();

test("the operator key is parsed once and removed from the environment", () => {
  assert.equal(operatorAddress(), op.publicKey.toBase58());
  assert.equal(process.env.STEP_OPERATOR_PRIVATE_KEY, undefined);
});

test("the server co-signs only the exact reviewed instructions, signed by the wallet", () => {
  const tx = checkSigned(wire([fee(), fileIx]), wallet, [fee(), fileIx]);
  assert.equal(tx.message.header.numRequiredSignatures, 2);
  // Wallet safety assertions (Lighthouse) and compute settings may be added.
  const assertion = new TransactionInstruction({ programId: new PublicKey(LIGHTHOUSE), keys: [{ pubkey: user.publicKey, isSigner: false, isWritable: false }], data: Buffer.from([9]) });
  checkSigned(wire([fee(), fileIx, assertion]), wallet, [fee(), fileIx]);
});

test("changed amounts, extra instructions, foreign signers and bad signatures are refused", () => {
  const more = SystemProgram.transfer({ fromPubkey: user.publicKey, toPubkey: op.publicKey, lamports: 1 });
  assert.throws(() => checkSigned(wire([more, fileIx]), wallet, [fee(), fileIx]), /changed/);
  const drain = SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: user.publicKey, lamports: 1_000_000_000 });
  assert.throws(() => checkSigned(wire([fee(), fileIx, drain]), wallet, [fee(), fileIx]), /changed/);
  const touchesOperator = new TransactionInstruction({ programId: new PublicKey(LIGHTHOUSE), keys: [{ pubkey: op.publicKey, isSigner: false, isWritable: false }], data: Buffer.from([9]) });
  assert.throws(() => checkSigned(wire([fee(), fileIx, touchesOperator]), wallet, [fee(), fileIx]), /changed/);
  // An account the review expects as a plain account must not become an extra required signer.
  const stranger = Keypair.generate();
  const asReviewed = new TransactionInstruction({ programId: program, keys: [{ pubkey: op.publicKey, isSigner: true, isWritable: true }, { pubkey: stranger.publicKey, isSigner: false, isWritable: true }], data: Buffer.from([1, 2, 3]) });
  const promoted = new TransactionInstruction({ programId: program, keys: [{ pubkey: op.publicKey, isSigner: true, isWritable: true }, { pubkey: stranger.publicKey, isSigner: true, isWritable: true }], data: Buffer.from([1, 2, 3]) });
  const partial = (ixs, signers) => { const tx = new VersionedTransaction(new TransactionMessage({ payerKey: user.publicKey, recentBlockhash: "11111111111111111111111111111111", instructions: ixs }).compileToLegacyMessage()); tx.sign(signers); return Buffer.from(tx.serialize()).toString("base64"); };
  assert.throws(() => checkSigned(partial([fee(), promoted], [user, stranger]), wallet, [fee(), asReviewed]), /changed/);
  const forged = Buffer.from(wire([fee(), fileIx]), "base64");
  forged[1] ^= 1; // first signature byte
  assert.throws(() => checkSigned(forged.toString("base64"), wallet, [fee(), fileIx]), /signature/);
  const other = Keypair.generate();
  assert.throws(() => checkSigned(wire([fee(), fileIx], [other], other.publicKey), wallet, [fee(), fileIx]), /changed/);
});
