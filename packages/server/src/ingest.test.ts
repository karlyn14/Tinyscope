import { describe, test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { buildApp } from "./app.js";
import { ApiKeyStore } from "./keys/apikeys.js";

const log = () => ({
  type: "log", event_id: randomUUID(), ts: Date.now(), service: "checkout",
  level: "INFO", message: "order created",
});
const metric = () => ({
  type: "metric", event_id: randomUUID(), ts: Date.now(), service: "checkout",
  kind: "counter", name: "orders_total", value: 1,
});

async function post(payload: unknown, raw = false) {
  const keys = new ApiKeyStore();
  const { key } = keys.create("test");
  const app = buildApp({ keys });
  const res = await app.inject({
    method: "POST", url: "/v1/ingest",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    payload: raw ? (payload as string) : JSON.stringify(payload),
  });
  await app.close();
  return res;
}

describe("GET /healthz", () => {
  test("returns ok", async () => {
    const app = buildApp();
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    await app.close();
  });
});

describe("POST /v1/ingest validation", () => {
  test("accepts a valid mixed batch", async () => {
    const res = await post({ events: [log(), metric()] });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ accepted: 2 });
  });

  test("rejects an empty batch", async () => {
    const res = await post({ events: [] });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_payload");
  });

  test("rejects more than 1000 events", async () => {
    const res = await post({ events: Array.from({ length: 1001 }, log) });
    expect(res.statusCode).toBe(400);
  });

  test("rejects unknown fields", async () => {
    const res = await post({ events: [{ ...log(), surprise: true }] });
    expect(res.statusCode).toBe(400);
  });

  test("rejects a bad event_id", async () => {
    const res = await post({ events: [{ ...log(), event_id: "not-a-uuid" }] });
    expect(res.statusCode).toBe(400);
  });

  test("rejects an invalid metric name", async () => {
    const res = await post({ events: [{ ...metric(), name: "bad name!" }] });
    expect(res.statusCode).toBe(400);
  });

  test("rejects a non-numeric metric value", async () => {
    const res = await post(
      `{"events":[{"type":"metric","event_id":"${randomUUID()}","ts":1,"service":"s","kind":"gauge","name":"m","value":"abc"}]}`,
      true,
    );
    expect(res.statusCode).toBe(400);
  });

  test("rejects malformed JSON with a clear error", async () => {
    const res = await post("{not json", true);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("bad_request");
  });

  test("rejects a body over the size limit", async () => {
    const big = { events: [{ ...log(), message: "x".repeat(1_100_000) }] };
    const res = await post(big);
    expect(res.statusCode).toBe(413);
  });
});
