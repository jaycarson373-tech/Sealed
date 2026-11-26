// JSON documents in the project's Vercel Blob store, under step/. Reads bypass the CDN cache.
import { put, list } from "@vercel/blob";

const path = (key) => {
  if (!/^[a-z0-9:_-]{1,120}$/i.test(key)) throw Error("Invalid storage key.");
  return `step/${key.replace(/:/g, "__")}.json`;
};

export async function get(key) {
  // @vercel/blob 2.x reports a missing blob from head() as a generic BlobError, so look it up by
  // exact pathname with list() and treat "not listed" as missing.
  const p = path(key);
  const { blobs } = await list({ prefix: p, limit: 5 });
  const meta = blobs.find((b) => b.pathname === p);
  if (!meta) return null;
  const r = await fetch(`${meta.url}?t=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw Error("Storage read failed.");
  return await r.json();
}

export async function set(key, value) {
  await put(path(key), JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v)), {
    access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60,
  });
}

export async function ids() {
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix: "step/window__", cursor, limit: 1000 });
    for (const b of page.blobs) out.push(b.pathname.replace(/^step\/window__|\.json$/g, ""));
    cursor = page.cursor;
  } while (cursor);
  return out;
}
