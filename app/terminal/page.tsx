import Terminal from "@/components/terminal";
import { xProfileUrl } from "@/lib/site-links.mjs";
import { deployment, writesEnabled } from "@/lib/enigma-deployment.mjs";
export const dynamic = "force-dynamic";
export default function Page() {
  const deployed = String(deployment.status) === "deployed";
  const prelaunchMessage = deployed
    ? "Program deployed on Solana mainnet. Deposits open when the site goes live."
    : "Prelaunch · deposits are closed. The compiled program supports 1–60 minute pools and a 1% wallet cap. Mainnet deployment is still required.";
  return <Terminal prelaunch={!deployed || !writesEnabled()} prelaunchMessage={prelaunchMessage} xUrl={xProfileUrl(process.env.ENIGMA_X_URL)} />;
}
