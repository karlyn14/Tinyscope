// Viva demo: shows how the ingest API treats gzip, including a zip bomb.
// Usage (PowerShell):  $env:TS_KEY="tsk_your_key"; node scripts/demo-gzip.mjs
// The key is read from the environment so it is never saved in the repo.
import { gzipSync } from "node:zlib";

const URL = process.env.TS_URL ?? "http://127.0.0.1:8080/v1/ingest";
const KEY = process.env.TS_KEY;
if (!KEY) {
  console.error('Set your API key first:  $env:TS_KEY="tsk_..."');
  process.exit(1);
}

const event = () => ({
  type: "log", event_id: crypto.randomUUID(), ts: Date.now(),
  service: "demo", level: "INFO", message: "hello",
});
const headers = (extra = {}) => ({ "content-type": "application/json", authorization: `Bearer ${KEY}`, ...extra });

async function send(label, body, extra) {
  const res = await fetch(URL, { method: "POST", headers: headers(extra), body });
  const json = await res.json().catch(() => ({}));
  console.log(`${label.padEnd(44)} -> ${res.status} ${json.error?.code ?? JSON.stringify(json)}`);
}

const batch = JSON.stringify({ events: [event(), event()] });
const bomb = gzipSync(Buffer.alloc(50 * 1024 * 1024)); // 50 MB of zeros

console.log(`Zip bomb: ${(bomb.length / 1024).toFixed(0)} KB on the wire, 50 MB when decompressed.\n`);
await send("1. plain JSON batch", batch);
await send("2. gzipped JSON batch", gzipSync(batch), { "content-encoding": "gzip" });
await send("3. not really gzip", Buffer.from("this is not gzip data"), { "content-encoding": "gzip" });
await send("4. truncated gzip", gzipSync(batch).subarray(0, 20), { "content-encoding": "gzip" });
await send("5. unsupported encoding (br)", batch, { "content-encoding": "br" });
await send("6. ZIP BOMB (50 MB inside)", bomb, { "content-encoding": "gzip" });
await send("7. plain JSON batch again (still healthy?)", batch);
