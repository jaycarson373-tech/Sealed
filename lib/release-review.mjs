import { bytes64 } from "./protocol.mjs";
import {
  assertArtifact,
  releaseIdentity,
  spendPlan,
  NETWORK_ALLOWANCE,
} from "./release-flow.mjs";
import {
  requireLamports,
  requireNetworkFee,
  requireSimulation,
} from "./simulation.mjs";

function reviewRent(rent) {
  for (const key of ["program", "programData", "buffer", "config", "addressTable"]) {
    const amount = rent?.[key];
    if (typeof amount !== "string" || !/^[1-9][0-9]*$/.test(amount))
      throw Error("Deployment rent could not be verified. Check the inputs again.");
    requireLamports(Number(amount), "Deployment rent");
  }
  return spendPlan(rent);
}

// Verify the wallet-specific plan again in the browser before showing approval.
export async function validateReleasePlan(plan, wallet) {
  if (plan?.cluster !== "mainnet-beta")
    throw Error("Wrong deployment network. Check the mainnet inputs again.");
  const expected = await releaseIdentity(wallet);
  if (
    !plan.identity ||
    Object.entries(expected).some(
      ([key, value]) => plan.identity[key] !== value,
    )
  )
    throw Error(
      "Deployment inputs belong to a different wallet or release. Check again.",
    );
  await assertArtifact(bytes64(plan.code));
  const cost = reviewRent(plan.rent);
  if (
    !plan.cost ||
    Object.entries(cost).some(([key, value]) => plan.cost[key] !== value)
  )
    throw Error("Deployment costs differ from the reviewed inputs. Check again.");
  if (
    typeof plan.balance !== "string" ||
    !/^[0-9]+$/.test(plan.balance)
  )
    throw Error("Deployment wallet balance could not be verified. Check again.");
  requireLamports(Number(plan.balance));
}

export function reviewReleaseSimulation(simulation, fee, reserved = "0") {
  requireSimulation(simulation);
  const verifiedFee = requireNetworkFee(fee);
  if (
    !/^[0-9]+$/.test(String(reserved)) ||
    BigInt(reserved) + verifiedFee > NETWORK_ALLOWANCE
  )
    throw Error(
      "Deployment network-fee allowance reached. No new signature was requested.",
    );
  return verifiedFee;
}
