import { describe, test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { buildApp } from "./app.js";
import { ApiKeyStore } from "./keys/apikeys.js";

// Fuzzing = throwing lots of weird input at the server and checking one rule:
// whatever we send, the server must answer with a clean 4xx (or 202 for valid input),
// never a 5xx, never a crash, and it must still be healthy afterwards.
// The random numbers are seeded, so any failure can be reproduced exactly.

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const int = (r: Rng, n: number) => Math.floor(r() * n);
const pick = <T>(r: Rng, xs: readonly T[]): T => xs[int(r, xs.length)]!;

const NASTY_STRINGS = ["", " ", "__proto__", "constructor", "\u0000", "\ud800", "😀".repeat(50), "a".repeat(5000), "<script>", "' OR 1=1 --", "\n\r\t", "../../etc/passwd"];

function randomValue(r: Rng, depth = 0): unknown {
  const kind = int(r, depth > 3 ? 6 : 8);
  switch (kind) {
    case 0: return null;
    case 1: return r() < 0.5;
    case 2: return pick(r, [0, -0, 1, -1, 1e308, -1e308, 2 ** 53, 0.1, Number.MAX_SAFE_INTEGER]);
    case 3: return pick(r, NASTY_STRINGS);
    case 4: return int(r, 1000);
    case 5: return "x".repeat(int(r, 300));
    case 6: return Array.from({ length: int(r, 5) }, () => randomValue(r, depth + 1));
    default: {
      const o: Record<string, unknown> = {};
      for (let i = 0; i < int(r, 5); i++) o[pick(r, ["events", "type", "message", "__proto__", "value", "a", "constructor"])] = randomValue(r, depth + 1);
      return o;
    }
  }
}

const validEvent = (r: Rng): Record<string, unknown> =>
  r() < 0.5
    ? { type: "log", event_id: randomUUID(), ts: Date.now(), service: "svc", level: pick(r, ["DEBUG", "INFO", "WARN", "ERROR"]), message: "hello", attrs: { a: 1, b: "x", c: true } }
    : { type: "metric", event_id: randomUUID(), ts: Date.now(), service: "svc", kind: pick(r, ["counter", "gauge", "histogram"]), name: "orders_total", value: 1.5, tags: { env: "prod" } };

function mutate(r: Rng, ev: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...ev };
  const keys = Object.keys(copy);
  const k = pick(r, keys);
  if (r() < 0.3) delete copy[k];
  else copy[k] = randomValue(r);
  if (r() < 0.2) copy[pick(r, ["extra", "__proto__", "x"])] = randomValue(r);
  return copy;
}

interface Case {
  label: string;
  body: Buffer | string;
  headers: Record<string, string>;
}

function makeCase(r: Rng): Case {
  const json = { "content-type": "application/json" };
  switch (int(r, 11)) {
    case 0: return { label: "random bytes as json", body: Buffer.from(Array.from({ length: int(r, 400) }, () => int(r, 256))), headers: json };
    case 1: return { label: "random bytes, odd content-type", body: Buffer.from(Array.from({ length: int(r, 200) }, () => int(r, 256))), headers: { "content-type": pick(r, ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/xml", ""]) } };
    case 2: return { label: "random JSON value", body: JSON.stringify(randomValue(r)), headers: json };
    case 3: return { label: "valid batch with mutated events", body: JSON.stringify({ events: Array.from({ length: 1 + int(r, 5) }, () => (r() < 0.6 ? mutate(r, validEvent(r)) : validEvent(r))) }), headers: json };
    case 4: return { label: "1001 events", body: JSON.stringify({ events: Array.from({ length: 1001 }, () => validEvent(r)) }), headers: json };
    case 5: return { label: "gzip of random bytes", body: gzipSync(Buffer.from(Array.from({ length: int(r, 300) }, () => int(r, 256)))), headers: { ...json, "content-encoding": "gzip" } };
    case 6: return { label: "gzip of a valid batch", body: gzipSync(JSON.stringify({ events: [validEvent(r)] })), headers: { ...json, "content-encoding": "gzip" } };
    case 7: { const g = gzipSync(JSON.stringify({ events: Array.from({ length: 10 }, () => validEvent(r)) })); return { label: "truncated gzip", body: g.subarray(0, 1 + int(r, g.length - 1)), headers: { ...json, "content-encoding": "gzip" } }; }
    case 8: { const n = 1000 + int(r, 9000); return { label: "deeply nested JSON", body: "[".repeat(n) + "]".repeat(n), headers: json }; }
    case 9: return { label: "odd content-encoding", body: JSON.stringify({ events: [validEvent(r)] }), headers: { ...json, "content-encoding": pick(r, ["br", "deflate", "compress", "gzip, gzip", "weird", "GZIP"]) } };
    default: return { label: "huge string field", body: JSON.stringify({ events: [{ ...validEvent(r), message: "x".repeat(20_000 + int(r, 5000)) }] }), headers: json };
  }
}

describe("fuzzing POST /v1/ingest", () => {
  const ALLOWED = new Set([202, 400, 401, 413, 415]);

  test("2,000 random requests never produce a 5xx, a crash or a malformed error", async () => {
    const keys = new ApiKeyStore();
    const { key } = keys.create("fuzz");
    // Huge limit so rate limiting does not get in the way of fuzzing validation.
    const app = buildApp({ keys, rateLimit: { capacity: 1e12, refillPerSecond: 1e12 } });
    const r = mulberry32(20261128);
    const seen = new Map<number, number>();

    for (let i = 0; i < 2000; i++) {
      const c = makeCase(r);
      const authMode = int(r, 4); // 0 none, 1 garbage, 2-3 valid (so most requests get past auth)
      const headers: Record<string, string> = { ...c.headers };
      if (authMode === 1) headers.authorization = pick(r, ["Bearer tsk_nope", "Basic abc", "Bearer", "tsk", "Bearer " + "a".repeat(2000)]);
      if (authMode >= 2) headers.authorization = `Bearer ${key}`;

      const res = await app.inject({ method: "POST", url: "/v1/ingest", headers, payload: c.body });
      seen.set(res.statusCode, (seen.get(res.statusCode) ?? 0) + 1);

      const ctx = `case ${i} (${c.label}, auth mode ${authMode}) -> ${res.statusCode}`;
      expect(ALLOWED.has(res.statusCode), ctx).toBe(true);
      if (authMode < 2) expect(res.statusCode, ctx).toBe(401); // never accepted without a valid key
      if (res.statusCode === 202) {
        expect(typeof res.json().accepted, ctx).toBe("number");
      } else {
        const body = res.json();
        expect(typeof body.error?.code, ctx).toBe("string");
        expect(typeof body.error?.message, ctx).toBe("string");
        expect(typeof body.error?.hint, ctx).toBe("string");
      }
    }

    // The server is still alive and still correct after all of that.
    expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    const good = await app.inject({
      method: "POST", url: "/v1/ingest",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      payload: JSON.stringify({ events: [validEvent(r)] }),
    });
    expect(good.statusCode).toBe(202);

    // Sanity check that the fuzzer really exercised several different outcomes.
    expect(seen.get(400)! > 100).toBe(true);
    expect(seen.get(401)! > 100).toBe(true);
    expect(seen.has(202)).toBe(true);
    await app.close();
  }, 60_000);

  test("the login endpoint also survives random input", async () => {
    const app = buildApp();
    const r = mulberry32(7);
    for (let i = 0; i < 300; i++) {
      const res = await app.inject({
        method: "POST", url: "/v1/auth/login",
        headers: { "content-type": "application/json" },
        payload: JSON.stringify(randomValue(r)),
      });
      expect([400, 401, 429], `login case ${i}`).toContain(res.statusCode);
    }
    expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    await app.close();
  }, 30_000);
});
