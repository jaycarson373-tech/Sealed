// JSON documents in the project's Vercel Blob store, under step/. Reads bypass the CDN cache.
import { put, head, list } from "@vercel/blob";

const path = (key) => {
  if (!/^[a-z0-9:_-]{1,120}$/i.test(key)) throw Error("Invalid storage key.");
  return `step/${key.replace(/:/g, "__")}.json`;
};

export async function get(key) {
  try {
    const meta = await head(path(key));
    const r = await fetch(`${meta.url}?t=${Date.now()}`, { cache: "no-store" });
    return r.ok ? await r.json() : null;
  } catch (e) {
    if (/not.?found/i.test(String(e?.name) + String(e?.message))) return null;
    throw e;
  }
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
