import type { Metadata } from "next";
import "./globals.css";
import { WalletProvider } from "@/components/wallet";
import TokenIdentity from "@/components/token-identity";
import { tokenMint } from "@/lib/site-links.mjs";
export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3143",
  ),
  title: "STEP — fair launches on pump.fun",
  description:
    "STEP: deposit SOL in a timed window, everyone buys together in one pooled pump.fun buy, max 1% per wallet. No snipers, no bundles.",
  icons: { icon: "/brand/step.svg", apple: "/brand/step.svg" },
  robots: { index: false, follow: false },
  openGraph: {
    title: "STEP",
    description: "One window. One pooled buy. Everyone gets in together.",
    images: [
      {
        url: "/brand/social.png",
        width: 1200,
        height: 630,
        alt: "STEP — fair launches on pump.fun",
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
