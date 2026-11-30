import { describe, test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { buildApp } from "../app.js";
import { UserStore } from "../auth/users.js";
import { ApiKeyStore } from "./apikeys.js";
import { TokenBucketLimiter } from "./ratelimit.js";

const batch = (n = 1) => ({
  events: Array.from({ length: n }, () => ({
    type: "log", event_id: randomUUID(), ts: Date.now(), service: "svc", level: "INFO", message: "hi",
  })),
});

describe("ApiKeyStore", () => {
  test("a created key verifies; a wrong or malformed one does not", () => {
    const s = new ApiKeyStore();
    const { key } = s.create("app");
    expect(key.startsWith("tsk_")).toBe(true);
    expect(s.verify(key)?.name).toBe("app");
    expect(s.verify(key + "x")).toBeNull();
    expect(s.verify("garbage")).toBeNull();
    expect(s.verify("")).toBeNull();
  });

  test("the plaintext key is never stored or listed", () => {
    const s = new ApiKeyStore();
    const { key, record } = s.create("app");
    expect(JSON.stringify(s.list())).not.toContain(key);
    expect(JSON.stringify(record)).not.toContain(key);
    // Look inside the store itself (private maps), not just its public methods.
    const inner = s as unknown as { byHash: Map<string, unknown>; byId: Map<string, unknown> };
    const dump = JSON.stringify([...inner.byHash.entries(), ...inner.byId.entries()]);
    expect(dump.length).toBeGreaterThan(50); // the check below is only meaningful if we really dumped something
    expect(dump).not.toContain(key);
  });

  test("revoked keys stop working", () => {
    const s = new ApiKeyStore();
    const { key, record } = s.create("app");
    expect(s.revoke(record.id)).toBe(true);
    expect(s.verify(key)).toBeNull();
    expect(s.revoke("no-such-id")).toBe(false);
  });

  test("tracks when a key was last used", () => {
    let t = 1000;
    const s = new ApiKeyStore(() => t);
    const { key, record } = s.create("app");
    expect(record.lastUsedAt).toBeNull();
    t = 5000;
    s.verify(key);
    expect(s.list()[0]!.lastUsedAt).toBe(5000);
  });

  test("importKey checks the format and refuses duplicates", () => {
    const s = new ApiKeyStore();
    expect(() => s.importKey("x", "short")).toThrow(/start with tsk_/);
    const good = "tsk_" + "a".repeat(40);
    s.importKey("x", good);
    expect(s.verify(good)).not.toBeNull();
    expect(() => s.importKey("y", good)).toThrow(/already exists/);
  });
});

describe("TokenBucketLimiter", () => {
  test("allows a burst up to capacity, then refuses", () => {
    const l = new TokenBucketLimiter(5, 1, () => 0);
    expect(l.take("k", 5)).toEqual({ allowed: true });
    const r = l.take("k", 1);
    expect(r.allowed).toBe(false);
  });

  test("refills over time, but never above capacity", () => {
    let t = 0;
    const l = new TokenBucketLimiter(5, 2, () => t);
    l.take("k", 5);
    t = 1000; // +2 tokens
    expect(l.take("k", 2)).toEqual({ allowed: true });
    expect(l.take("k", 1).allowed).toBe(false);
    t = 1_000_000; // a long time later: capped at 5, not 2 million
    expect(l.take("k", 5)).toEqual({ allowed: true });
    expect(l.take("k", 1).allowed).toBe(false);
  });

  test("reports a sensible retry-after", () => {
    const l = new TokenBucketLimiter(10, 5, () => 0);
    l.take("k", 10);
    expect(l.take("k", 10)).toEqual({ allowed: false, retryAfterSeconds: 2 });
  });

  test("keys are independent", () => {
    const l = new TokenBucketLimiter(1, 1, () => 0);
    l.take("a", 1);
    expect(l.take("a", 1).allowed).toBe(false);
    expect(l.take("b", 1).allowed).toBe(true);
  });

  test("a cost above capacity is clamped instead of blocking forever", () => {
    const l = new TokenBucketLimiter(10, 1, () => 0);
    expect(l.take("k", 5000)).toEqual({ allowed: true });
  });
});

describe("ingest authentication", () => {
  async function setup() {
    const keys = new ApiKeyStore();
    const { key, record } = keys.create("app");
    return { app: buildApp({ keys }), key, record, keys };
  }
  const post = (app: ReturnType<typeof buildApp>, headers: Record<string, string>, payload: string) =>
    app.inject({ method: "POST", url: "/v1/ingest", headers: { "content-type": "application/json", ...headers }, payload });

  test("no key gives 401 with a WWW-Authenticate header", async () => {
    const { app } = await setup();
    const res = await post(app, {}, JSON.stringify(batch()));
    expect(res.statusCode).toBe(401);
    expect(res.headers["www-authenticate"]).toContain("Bearer");
    expect(res.json().error.code).toBe("invalid_api_key");
    await app.close();
  });

  test("a wrong key, a wrong scheme and a malformed header are all 401", async () => {
    const { app, key } = await setup();
    const body = JSON.stringify(batch());
    expect((await post(app, { authorization: "Bearer tsk_nope" }, body)).statusCode).toBe(401);
    expect((await post(app, { authorization: `Basic ${key}` }, body)).statusCode).toBe(401);
    expect((await post(app, { authorization: "Bearer" }, body)).statusCode).toBe(401);
    await app.close();
  });

  test("a valid key is accepted", async () => {
    const { app, key } = await setup();
    const res = await post(app, { authorization: `Bearer ${key}` }, JSON.stringify(batch(3)));
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ accepted: 3 });
    await app.close();
  });

  test("a revoked key is rejected", async () => {
    const { app, key, record, keys } = await setup();
    keys.revoke(record.id);
    const res = await post(app, { authorization: `Bearer ${key}` }, JSON.stringify(batch()));
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  test("authentication happens BEFORE the body is parsed", async () => {
    const { app } = await setup();
    // Invalid JSON with no key: if the body were parsed first this would be a 400.
    const res = await post(app, {}, "{definitely not json");
    expect(res.statusCode).toBe(401);
    await app.close();
  });
});

describe("ingest rate limiting", () => {
  test("429 with Retry-After once the key is over its limit, then recovers", async () => {
    let t = 0;
    const keys = new ApiKeyStore();
    const { key } = keys.create("app");
    const app = buildApp({ keys, rateLimit: { capacity: 3, refillPerSecond: 1, now: () => t } });
    const send = (n: number) =>
      app.inject({
        method: "POST", url: "/v1/ingest",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        payload: JSON.stringify(batch(n)),
      });

    expect((await send(2)).statusCode).toBe(202);
    const limited = await send(2);
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect(limited.json().error.code).toBe("rate_limited");

    t += 1000; // one second later, one more token has refilled
    expect((await send(2)).statusCode).toBe(202);
    await app.close();
  });

  test("one key being limited does not affect another key", async () => {
    const keys = new ApiKeyStore();
    const a = keys.create("a").key;
    const b = keys.create("b").key;
    const app = buildApp({ keys, rateLimit: { capacity: 1, refillPerSecond: 0.001, now: () => 0 } });
    const send = (key: string) =>
      app.inject({
        method: "POST", url: "/v1/ingest",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        payload: JSON.stringify(batch(1)),
      });
    expect((await send(a)).statusCode).toBe(202);
    expect((await send(a)).statusCode).toBe(429);
    expect((await send(b)).statusCode).toBe(202);
    await app.close();
  });

  test("invalid payloads do not use up tokens", async () => {
    const keys = new ApiKeyStore();
    const { key } = keys.create("app");
    const app = buildApp({ keys, rateLimit: { capacity: 1, refillPerSecond: 0.001, now: () => 0 } });
    const headers = { "content-type": "application/json", authorization: `Bearer ${key}` };
    expect((await app.inject({ method: "POST", url: "/v1/ingest", headers, payload: JSON.stringify({ events: [] }) })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/v1/ingest", headers, payload: JSON.stringify(batch(1)) })).statusCode).toBe(202);
    await app.close();
  });
});

describe("key management routes", () => {
  async function signedIn() {
    const users = new UserStore();
    await users.create("admin@example.com", "correct-horse-battery");
    const keys = new ApiKeyStore();
    const app = buildApp({ users, keys });
    const res = await app.inject({
      method: "POST", url: "/v1/auth/login",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ email: "admin@example.com", password: "correct-horse-battery" }),
    });
    const cookie = String(res.headers["set-cookie"]).split(";")[0]!;
    return { app, cookie };
  }
  const json = { "content-type": "application/json" };

  test("every key route needs a signed-in session", async () => {
    const { app } = await signedIn();
    expect((await app.inject({ method: "POST", url: "/v1/keys", headers: json, payload: '{"name":"x"}' })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/keys" })).statusCode).toBe(401);
    expect((await app.inject({ method: "DELETE", url: "/v1/keys/abc" })).statusCode).toBe(401);
    await app.close();
  });

  test("create returns the key once, and that key works for ingest", async () => {
    const { app, cookie } = await signedIn();
    const created = await app.inject({ method: "POST", url: "/v1/keys", headers: { ...json, cookie }, payload: '{"name":"my-app"}' });
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body.key).toMatch(/^tsk_/);
    expect(body.name).toBe("my-app");

    const ingest = await app.inject({
      method: "POST", url: "/v1/ingest",
      headers: { ...json, authorization: `Bearer ${body.key}` },
      payload: JSON.stringify(batch(1)),
    });
    expect(ingest.statusCode).toBe(202);
    await app.close();
  });

  test("listing never includes the secret key", async () => {
    const { app, cookie } = await signedIn();
    const created = (await app.inject({ method: "POST", url: "/v1/keys", headers: { ...json, cookie }, payload: '{"name":"k"}' })).json();
    const list = await app.inject({ method: "GET", url: "/v1/keys", headers: { cookie } });
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(created.key);
    expect(list.json().keys).toHaveLength(1);
    expect(list.json().keys[0].prefix).toBe(created.prefix);
    await app.close();
  });

  test("revoking stops the key; unknown ids are 404", async () => {
    const { app, cookie } = await signedIn();
    const created = (await app.inject({ method: "POST", url: "/v1/keys", headers: { ...json, cookie }, payload: '{"name":"k"}' })).json();
    expect((await app.inject({ method: "DELETE", url: `/v1/keys/${created.id}`, headers: { cookie } })).statusCode).toBe(204);
    const ingest = await app.inject({
      method: "POST", url: "/v1/ingest",
      headers: { ...json, authorization: `Bearer ${created.key}` },
      payload: JSON.stringify(batch(1)),
    });
    expect(ingest.statusCode).toBe(401);
    expect((await app.inject({ method: "DELETE", url: "/v1/keys/nope", headers: { cookie } })).statusCode).toBe(404);
    await app.close();
  });

  test("a key needs a name", async () => {
    const { app, cookie } = await signedIn();
    expect((await app.inject({ method: "POST", url: "/v1/keys", headers: { ...json, cookie }, payload: '{"name":"   "}' })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/v1/keys", headers: { ...json, cookie }, payload: "{}" })).statusCode).toBe(400);
    await app.close();
  });
});
