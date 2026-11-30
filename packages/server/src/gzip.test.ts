import { describe, test, expect } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { buildApp } from "./app.js";
import { limitedGunzip } from "./gzip.js";
import { ApiKeyStore } from "./keys/apikeys.js";

const event = () => ({
  type: "log", event_id: randomUUID(), ts: Date.now(), service: "svc", level: "INFO", message: "hello",
});
const batchJson = (n = 2) => JSON.stringify({ events: Array.from({ length: n }, event) });

function setup() {
  const keys = new ApiKeyStore();
  const { key } = keys.create("t");
  const app = buildApp({ keys });
  const send = (payload: Buffer | string, headers: Record<string, string> = {}, auth = true) =>
    app.inject({
      method: "POST",
      url: "/v1/ingest",
      headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${key}` } : {}), ...headers },
      payload,
    });
  return { app, send };
}

describe("limitedGunzip (unit)", () => {
  async function run(input: Buffer, max: number) {
    const out = limitedGunzip(Readable.from([input]), max);
    const chunks: Buffer[] = [];
    return new Promise<{ bytes: number; error?: Error & { statusCode?: number; apiCode?: string } }>((resolve) => {
      out.on("data", (c: Buffer) => chunks.push(c));
      out.on("end", () => resolve({ bytes: Buffer.concat(chunks).length }));
      out.on("error", (error) => resolve({ bytes: Buffer.concat(chunks).length, error }));
    });
  }

  test("passes valid data through unchanged", async () => {
    const raw = Buffer.from("hello world ".repeat(1000));
    const r = await run(gzipSync(raw), 1_000_000);
    expect(r.error).toBeUndefined();
    expect(r.bytes).toBe(raw.length);
  });

  test("a zip bomb is stopped at the cap and never emits more than the cap", async () => {
    const bomb = gzipSync(Buffer.alloc(50 * 1024 * 1024)); // 50 MB of zeros, a few dozen KB compressed
    expect(bomb.length).toBeLessThan(200_000);
    const r = await run(bomb, 1_000_000);
    expect(r.error?.statusCode).toBe(413);
    expect(r.error?.apiCode).toBe("payload_too_large");
    expect(r.bytes).toBeLessThanOrEqual(1_000_000);
  });

  test("garbage is a 400 invalid_gzip", async () => {
    const r = await run(randomBytes(500), 1_000_000);
    expect(r.error?.statusCode).toBe(400);
    expect(r.error?.apiCode).toBe("invalid_gzip");
  });

  test("a truncated gzip file is a 400, not a hang", async () => {
    const good = gzipSync(Buffer.from("x".repeat(10_000)));
    const r = await run(good.subarray(0, Math.floor(good.length / 2)), 1_000_000);
    expect(r.error?.statusCode).toBe(400);
  });
});

describe("POST /v1/ingest with Content-Encoding", () => {
  test("accepts a gzipped batch", async () => {
    const { app, send } = setup();
    const res = await send(gzipSync(batchJson(3)), { "content-encoding": "gzip" });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ accepted: 3 });
    await app.close();
  });

  test("identity encoding still works", async () => {
    const { app, send } = setup();
    expect((await send(batchJson(1), { "content-encoding": "identity" })).statusCode).toBe(202);
    await app.close();
  });

  test("invalid gzip data is a 400 invalid_gzip", async () => {
    const { app, send } = setup();
    const res = await send(randomBytes(300), { "content-encoding": "gzip" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_gzip");
    await app.close();
  });

  test("plain JSON labelled as gzip is a 400", async () => {
    const { app, send } = setup();
    const res = await send(batchJson(1), { "content-encoding": "gzip" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_gzip");
    await app.close();
  });

  test("a truncated gzip body is a 400", async () => {
    const { app, send } = setup();
    const good = gzipSync(batchJson(20));
    const res = await send(good.subarray(0, good.length - 10), { "content-encoding": "gzip" });
    expect(res.statusCode).toBe(400);
    await app.close();
  });

  test("a zip bomb is refused with 413 and the server keeps working", async () => {
    const { app, send } = setup();
    const bomb = gzipSync(Buffer.alloc(20 * 1024 * 1024));
    const res = await send(bomb, { "content-encoding": "gzip" });
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe("payload_too_large");
    // still healthy afterwards
    expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    expect((await send(batchJson(1))).statusCode).toBe(202);
    await app.close();
  });

  test("an unauthenticated zip bomb is a 401 before any decompression", async () => {
    const { app, send } = setup();
    const bomb = gzipSync(Buffer.alloc(20 * 1024 * 1024));
    const res = await send(bomb, { "content-encoding": "gzip" }, false);
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  test("other encodings are refused with 415", async () => {
    const { app, send } = setup();
    for (const enc of ["br", "deflate", "gzip, identity"]) {
      const res = await send(batchJson(1), { "content-encoding": enc });
      expect(res.statusCode).toBe(415);
      expect(res.json().error.code).toBe("unsupported_encoding");
    }
    await app.close();
  });

  test("a valid gzip with an invalid batch is a normal 400 invalid_payload", async () => {
    const { app, send } = setup();
    const res = await send(gzipSync(JSON.stringify({ events: [] })), { "content-encoding": "gzip" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_payload");
    await app.close();
  });
});
