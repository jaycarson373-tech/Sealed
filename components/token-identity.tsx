"use client";
import { useState } from "react";

export default function TokenIdentity({ mint }: { mint: string | null }) {
  const [status, setStatus] = useState("");
  if (!mint) return null;
  async function copy() {
    setStatus("");
    try {
      await navigator.clipboard.writeText(mint!);
      setStatus("Copied");
    } catch {
      setStatus("Copy unavailable. Select the address to copy manually.");
    }
  }
  return (
    <aside className="token-identity" aria-label="Enigma token address">
      <span>CA</span>
      <code>{mint}</code>
      <button type="button" aria-label="Copy Enigma contract address" onClick={() => void copy()}>Copy</button>
      <a href={`https://solscan.io/token/${mint}`} target="_blank" rel="noopener noreferrer">Explorer</a>
      <span className="token-copy-status" role="status">{status}</span>
    </aside>
  );
}
