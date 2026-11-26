import type { Metadata } from "next";
import "./globals.css";
import { WalletProvider } from "@/components/wallet";
import TokenIdentity from "@/components/token-identity";
import { tokenMint } from "@/lib/site-links.mjs";
export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3143",
  ),
  title: "IPO — Powered by Enigma",
  description:
    "Launch on Enigma. Pool SOL for 1–60 minutes on a virtual curve, with a maximum 1% token allocation per wallet and beneficiary delivery after the Pump.fun launch.",
  icons: { icon: "/brand/ipo.svg", apple: "/brand/icon.png" },
  robots: { index: false, follow: false },
  openGraph: {
    title: "IPO",
    description: "A public window. One pooled first buy. Launch on Enigma.",
    images: [
      {
        url: "/brand/social.png",
        width: 1200,
        height: 630,
        alt: "Launch on Enigma — a launchpad on Solana",
      },
    ],
  },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <TokenIdentity mint={tokenMint(process.env.ENIGMA_TOKEN_MINT)} />
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
