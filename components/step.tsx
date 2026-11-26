"use client";
import { useEffect, useRef, useState } from "react";
import { getTransactionDecoder, getBase64EncodedWireTransaction, getBase64Encoder } from "@solana/kit";
import WalletButton, { useEnigmaWallet } from "./wallet";

const solStr = (l: string | number | bigint) => (Number(l) / 1e9).toLocaleString(undefined, { maximumFractionDigits: 4 });
const toLamports = (s: string) => {
  const m = /^(\d+)(?:\.(\d{0,9}))?$/.exec(s.trim());
  if (!m) return null;
  return (BigInt(m[1]) * 1_000_000_000n + BigInt((m[2] || "").padEnd(9, "0"))).toString();
};
async function api(body: any) {
  const r = await fetch("/api/step", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw Error(j.error || "Request failed.");
  return j;
}
/** Wallet signs the reviewed bytes only; the server checks them again before sending. */
async function sign(signer: any, wire: string) {
  const tx: any = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
  let signed: any;
  if ("modifyAndSignTransactions" in signer) [signed] = await signer.modifyAndSignTransactions([tx]);
  else { const [sigs] = await signer.signTransactions([tx]); signed = { ...tx, signatures: { ...tx.signatures, ...sigs } }; }
  return getBase64EncodedWireTransaction(signed);
}
function usePay() {
  const { connected } = useEnigmaWallet();
  const wallet = connected?.account.address as string | undefined;
  return { wallet, pay: async (prepare: any, send: any) => {
    if (!connected?.signer || !wallet) throw Error("Connect a wallet first.");
    const p = await api({ ...prepare, wallet });
    const wire = await sign(connected.signer, p.wire);
    return api({ ...send, wallet, wire });
  } };
}

export function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="step-page">
    <header className="step-top"><a className="brand" href="/home.html"><img src="/brand/step.svg" alt="" /> STEP</a>
      <nav><a href="/windows">Windows</a><a href="/docs">How it works</a><a className="btn primary" href="/launch">Launch a coin</a><WalletButton /></nav></header>
    <main className="step-main"><h1>{title}</h1>{children}</main>
  </div>;
}

export function LaunchForm() {
  const { wallet, pay } = usePay();
  const [f, setF] = useState({ name: "", symbol: "", description: "", twitter: "", website: "", minutes: 15, capBps: 100 });
  const [file, setFile] = useState<File | null>(null);
  const [uri, setUri] = useState("");
  const [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function go(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    try {
      if (!wallet) throw Error("Connect a wallet first.");
      let u = uri;
      if (!u) {
        if (!file) throw Error("Choose a coin image.");
        setBusy("Uploading image…");
        const form = new FormData();
        form.set("file", file); for (const k of ["name", "symbol", "description", "twitter", "website"]) form.set(k, (f as any)[k]);
        const r = await fetch("/api/upload", { method: "POST", body: form }), j = await r.json();
        if (!r.ok) throw Error(j.error); u = j.uri; setUri(u);
      }
      setBusy("Approve the 0.03 SOL launch fee in your wallet…");
      const draft = { name: f.name, symbol: f.symbol, uri: u, minutes: Number(f.minutes), capBps: Number(f.capBps) };
      const { window: w } = await pay({ action: "prepare-create", draft }, { action: "create", draft });
      location.href = `/w/${w.id}`;
    } catch (e: any) { setErr(e.message || "Something went wrong."); } finally { setBusy(""); }
  }
  return <form className="step-card step-form" onSubmit={go}>
    <label>Name<input required maxLength={32} value={f.name} onChange={(e) => { setUri(""); set("name")(e); }} /></label>
    <label>Ticker<input required maxLength={10} pattern="[A-Za-z0-9]{1,10}" value={f.symbol} onChange={(e) => { setUri(""); set("symbol")(e); }} /></label>
    <label>Image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { setUri(""); setFile(e.target.files?.[0] || null); }} /></label>
    <label>Description<textarea maxLength={1000} value={f.description} onChange={(e) => { setUri(""); set("description")(e); }} /></label>
    <div className="row"><label>X link<input placeholder="https://x.com/…" value={f.twitter} onChange={(e) => { setUri(""); set("twitter")(e); }} /></label>
      <label>Website<input placeholder="https://…" value={f.website} onChange={(e) => { setUri(""); set("website")(e); }} /></label></div>
    <div className="row"><label>Window<select value={f.minutes} onChange={set("minutes")}>{[5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></label>
      <label>Wallet cap<select value={f.capBps} onChange={set("capBps")}>{[100, 200, 300].map((b) => <option key={b} value={b}>{b / 100}% of supply</option>)}</select></label></div>
    <p className="muted">The window opens as soon as the 0.03 SOL fee confirms. When it closes, STEP creates the coin on pump.fun and buys it for every depositor in one transaction. If less than 1 SOL is deposited, everyone is refunded.</p>
    <button className="btn primary" disabled={!!busy}>{busy || (wallet ? "Open window · 0.03 SOL" : "Connect a wallet to launch")}</button>
    {err && <p className="err" role="alert">{err}</p>}
  </form>;
}

const LABEL: Record<string, string> = { open: "Open", launching: "Launching on pump.fun", allocating: "Allocating", delivering: "Delivering tokens", refunding: "Returning SOL", done: "Done" };
function useCountdown(to: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((to - now) / 1000));
  return { left: s, text: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };
}

export function WindowView({ id }: { id: string }) {
  const { wallet, pay } = usePay();
  const [d, setD] = useState<any>(null), [err, setErr] = useState(""), [amt, setAmt] = useState("0.5"), [busy, setBusy] = useState(""), [msg, setMsg] = useState("");
  const settling = useRef(false);
  const [fees, setFees] = useState<any>(null);
  useEffect(() => { fetch(`/api/step/fees${wallet ? `?wallet=${wallet}` : ""}`, { cache: "no-store" }).then((r) => r.json()).then(setFees).catch(() => {}); }, [wallet, d?.window?.status]);
  async function load() {
    const r = await fetch(`/api/step?id=${id}`, { cache: "no-store" }), j = await r.json();
    if (!r.ok) setErr(j.error); else setD(j);
    return j;
  }
  useEffect(() => { void load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [id]);
  const w = d?.window, cd = useCountdown(w?.closesAt || 0);
  useEffect(() => { // after close, keep nudging settlement until done
    if (!w || w.status === "done" || cd.left > 0 || settling.current) return;
    settling.current = true;
    fetch("/api/step/settle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).finally(() => { settling.current = false; void load(); });
  }, [w?.status, cd.left, d]);
  if (err) return <p className="err">{err}</p>;
  if (!w) return <p className="muted">Loading…</p>;
  const open = w.status === "open" && cd.left > 0;
  const mine = wallet && w.live?.byWallet?.[wallet];
  const alloc = wallet && w.allocations?.[wallet];
  async function deposit() {
    setMsg(""); setErr("");
    try {
      const lamports = toLamports(amt); if (!lamports) throw Error("Enter an amount in SOL.");
      setBusy("Approve in your wallet…");
      await pay({ action: "prepare-deposit", id, lamports }, { action: "deposit", id, lamports });
      setMsg(`Deposited ${amt} SOL.`); await load();
    } catch (e: any) { setMsg(e.message); } finally { setBusy(""); }
  }
  return <div className="step-grid">
    <section className="step-card">
      <Meta uri={w.uri} />
      <h2>{w.name} <span className="muted">${w.symbol}</span></h2>
      <div className="stats">
        <div><b>{open ? cd.text : LABEL[w.status] || (w.status === "open" ? "Closing" : w.status)}</b><span>{open ? "left in window" : "status"}</span></div>
        <div><b>{solStr(w.live?.raised ?? Object.values(w.result?.deposited || {}).reduce((a: number, b: any) => a + Number(b), 0))} SOL</b><span>deposited</span></div>
        <div><b>{w.live?.wallets ?? Object.keys(w.result?.deposited || {}).length}</b><span>wallets</span></div>
        <div><b>{w.capBps / 100}%</b><span>wallet cap</span></div>
      </div>
      {w.mint && <p>Coin: <a href={`https://pump.fun/coin/${w.mint}`} target="_blank" rel="noreferrer">{w.mint}</a></p>}
    </section>
    <section className="step-card">
      {open ? <>
        <h3>Deposit SOL</h3>
        <div className="row"><input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /><span className="unit">SOL</span></div>
        <button className="btn primary" disabled={!!busy || !wallet} onClick={deposit}>{busy || (wallet ? "Deposit" : "Connect a wallet")}</button>
        {!wallet && <WalletButton />}
        <p className="muted">Min {solStr(d.info.minDeposit)} SOL. Everyone buys at the same price at close. SOL over your cap is returned. {solStr(d.info.deliveryFee)} SOL per wallet covers your token account and delivery.</p>
      </> : <>
        <h3>{LABEL[w.status] || "Window closed"}</h3>
        <p className="muted">{w.status === "done" ? (w.result?.status === "refund" ? "The minimum raise was not met. All SOL was returned." : "Tokens delivered and unused SOL returned.") : "Settling: pooled buy, then token delivery, then refunds. This page updates by itself."}</p>
      </>}
      {mine && <p>Your deposits: <b>{solStr(mine)} SOL</b></p>}
      {alloc && <p>Your tokens: <b>{(Number(alloc) / 1e6).toLocaleString()}</b></p>}
      {w.mint && fees?.coins?.[w.mint] && <p className="muted">Creator fees so far: {solStr(fees.coins[w.mint].earned)} SOL · {solStr(fees.coins[w.mint].contributors)} to contributors · {solStr(fees.coins[w.mint].liquidityAdded)} added to liquidity</p>}
      {w.result?.accepted?.[wallet || ""] && fees?.you && <p>Your fee earnings: <b>{solStr(fees.you.paid)} SOL paid</b>{BigInt(fees.you.owed) > 0n ? ` · ${solStr(fees.you.owed)} SOL pending` : ""}</p>}
      {msg && <p role="status">{msg}</p>}
    </section>
  </div>;
}

function Meta({ uri }: { uri: string }) {
  const [img, setImg] = useState("");
  useEffect(() => { fetch(uri).then((r) => r.json()).then((m) => setImg(m.image)).catch(() => {}); }, [uri]);
  return img ? <img className="coin" src={img} alt="" /> : <div className="coin" />;
}

export function WindowList() {
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { fetch("/api/step", { cache: "no-store" }).then((r) => r.json()).then((j) => setList(j.windows || [])).catch(() => setList([])); }, []);
  if (!list) return <p className="muted">Loading…</p>;
  if (!list.length) return <div className="step-card"><p>No windows yet.</p><a className="btn primary" href="/launch">Launch the first coin</a></div>;
  return <div className="step-list">{list.map((w) => <a key={w.id} className="step-card item" href={`/w/${w.id}`}>
    <Meta uri={w.uri} /><div><b>{w.name}</b> <span className="muted">${w.symbol}</span><br />
      <span className="muted">{w.status === "open" && Date.now() < w.closesAt ? `Open · closes ${new Date(w.closesAt).toLocaleTimeString()}` : LABEL[w.status] || w.status}</span></div></a>)}</div>;
}
