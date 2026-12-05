import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { releaseIdentity, spendPlan } from "../lib/release-flow.mjs";
import {
  validateReleasePlan,
  reviewReleaseSimulation,
} from "../lib/release-review.mjs";
const wallet = "11111111111111111111111111111111";
async function plan() {
  const rent = {
    program: "833120",
    programData: "563661560",
    buffer: "563620920",
    config: "1341120",
    addressTable: "5323840",
  };
  return {
    cluster: "mainnet-beta",
    identity: await releaseIdentity(wallet),
    rent,
    code: readFileSync(
      new URL("../releases/v2/enigma.so", import.meta.url),
    ).toString("base64"),
    cost: spendPlan(rent),
    balance: "2000000000",
  };
}
test("deployment review requires the exact wallet, artifact, mainnet and bounded rent plan", async () => {
  const good = await plan();
  await validateReleasePlan(good, wallet);
  for (const changed of [
    { ...good, cluster: "devnet" },
    { ...good, identity: { ...good.identity, wallet: good.identity.program } },
    { ...good, identity: { ...good.identity, program: wallet } },
    { ...good, code: Buffer.from("unreviewed").toString("base64") },
    { ...good, cost: { ...good.cost, conservativeBalance: "1" } },
    { ...good, balance: "9007199254740992" },
    { ...good, balance: null },
    { ...good, rent: { ...good.rent, program: "0" } },
    { ...good, rent: { ...good.rent, program: 833120 } },
    { ...good, rent: { ...good.rent, program: "9007199254740992" } },
  ])
    await assert.rejects(() => validateReleasePlan(changed, wallet));
  const expensive = { ...good, rent: { ...good.rent, buffer: "1000000000" } };
  expensive.cost = spendPlan(expensive.rent);
  await validateReleasePlan(expensive, wallet);
});
test("deployment signing rejects absent simulation evidence and invalid fees before requesting a signature", () => {
  const good = {
    context: { slot: 123 },
    value: { err: null, unitsConsumed: 100000 },
  };
  assert.equal(reviewReleaseSimulation(good, 5000, "19995000"), 5000n);
  for (const sim of [
    null,
    {},
    { value: { err: null } },
    { context: { slot: 123 }, value: {} },
    {
      ...good,
      value: {
        ...good.value,
        err: { InstructionError: [0, "InvalidArgument"] },
      },
    },
  ])
    assert.throws(() => reviewReleaseSimulation(sim, 5000));
  for (const fee of [null, undefined, 0, -1, 1.5, "5000", 1000001])
    assert.throws(() => reviewReleaseSimulation(good, fee));
  assert.throws(
    () => reviewReleaseSimulation(good, 5000, "19995001"),
    /allowance/,
  );
  assert.throws(
    () => reviewReleaseSimulation(good, 5000, "invalid"),
    /allowance/,
  );
});
