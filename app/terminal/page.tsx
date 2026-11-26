import Terminal from "@/components/terminal";
import { xProfileUrl } from "@/lib/site-links.mjs";
import { deployment } from "@/lib/enigma-deployment.mjs";
export default function Page() {
  const deployed = String(deployment.status) === "deployed-reviewed";
  const prelaunchMessage = deployed
    ? "Program deployed on Solana mainnet. Deposits remain closed pending the first funded launch-and-delivery acceptance."
    : "Prelaunch · deposits are closed. The compiled program supports 1–60 minute pools and a 1% wallet cap. Mainnet deployment and the first funded launch are still required.";
  return <Terminal prelaunch={!deployed || !deployment.executionAccepted} prelaunchMessage={prelaunchMessage} xUrl={xProfileUrl(process.env.ENIGMA_X_URL)} />;
}
