import { describe, test, expect } from "vitest";
import { buildApp } from "../app.js";
import { hashPassword, verifyPassword } from "./password.js";
import { SessionStore } from "./sessions.js";
import { FailureLimiter } from "./limiter.js";
import { UserStore } from "./users.js";

const EMAIL = "admin@example.com";
const PASSWORD = "correct-horse-battery";

async function makeApp() {
  const users = new UserStore();
  await users.create(EMAIL, PASSWORD);
  return buildApp({ users });
}

function login(app: Awaited<ReturnType<typeof makeApp>>, body: unknown) {
  return app.inject({
    method: "POST",
    url: "/v1/auth/login",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify(body),
  });
}

/** "name=value; HttpOnly; ..." -> "name=value" so we can send it back as a Cookie header. */
const cookieFrom = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"]).split(";")[0]!;

describe("password hashing", () => {
  test("accepts the right password and rejects the wrong one", async () => {
    const h = await hashPassword("a-long-password");
    expect(await verifyPassword("a-long-password", h)).toBe(true);
    expect(await verifyPassword("a-long-passworD", h)).toBe(false);
  });

  test("same password hashes differently each time (random salt)", async () => {
    expect(await hashPassword("same-password-x")).not.toBe(await hashPassword("same-password-x"));
  });

  test("rejects a malformed stored hash instead of throwing", async () => {
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });

  test("the stored value never contains the password", async () => {
    expect(await hashPassword("super-secret-pass")).not.toContain("super-secret-pass");
  });
});

describe("UserStore", () => {
  test("refuses short passwords and duplicate emails", async () => {
    const users = new UserStore();
    await expect(users.create("a@b.co", "short")).rejects.toThrow(/at least 10/);
    await users.create("a@b.co", "long-enough-pass");
    await expect(users.create("A@B.CO", "long-enough-pass")).rejects.toThrow(/already/);
  });
});

describe("SessionStore", () => {
  test("a session expires after its ttl", () => {
    let t = 1000;
    const s = new SessionStore(500, () => t);
    const id = s.create("user-1");
    expect(s.get(id)).toBe("user-1");
    t += 501;
    expect(s.get(id)).toBeNull();
  });

  test("unknown ids are rejected", () => {
    expect(new SessionStore().get("nope")).toBeNull();
  });
});

describe("FailureLimiter", () => {
  test("blocks after max failures, then allows again after the window", () => {
    let t = 0;
    const l = new FailureLimiter(3, 1000, () => t);
    for (let i = 0; i < 3; i++) l.recordFailure("k");
    expect(l.retryAfterSeconds("k")).toBeGreaterThan(0);
    t += 1001;
    expect(l.retryAfterSeconds("k")).toBe(0);
  });
});

describe("auth routes", () => {
  test("login succeeds and sets a hardened cookie", async () => {
    const app = await makeApp();
    const res = await login(app, { email: EMAIL, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ user: { email: EMAIL } });
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/");
    await app.close();
  });

  test("email is case-insensitive", async () => {
    const app = await makeApp();
    const res = await login(app, { email: "ADMIN@Example.com", password: PASSWORD });
    expect(res.statusCode).toBe(200);
    await app.close();
  });

  test("wrong password and unknown email give the same 401", async () => {
    const app = await makeApp();
    const wrong = await login(app, { email: EMAIL, password: "not-the-password" });
    const unknown = await login(app, { email: "nobody@example.com", password: "whatever-pass" });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
    await app.close();
  });

  test("malformed login body is a 400", async () => {
    const app = await makeApp();
    expect((await login(app, { email: "not-an-email", password: "x" })).statusCode).toBe(400);
    expect((await login(app, { email: EMAIL })).statusCode).toBe(400);
    await app.close();
  });

  test("/me needs a valid session", async () => {
    const app = await makeApp();
    expect((await app.inject({ method: "GET", url: "/v1/auth/me" })).statusCode).toBe(401);
    const res = await login(app, { email: EMAIL, password: PASSWORD });
    const me = await app.inject({ method: "GET", url: "/v1/auth/me", headers: { cookie: cookieFrom(res) } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ user: { email: EMAIL } });
    await app.close();
  });

  test("a forged session cookie is rejected", async () => {
    const app = await makeApp();
    const me = await app.inject({ method: "GET", url: "/v1/auth/me", headers: { cookie: "tinyscope_session=forged" } });
    expect(me.statusCode).toBe(401);
    await app.close();
  });

  test("logout really ends the session", async () => {
    const app = await makeApp();
    const res = await login(app, { email: EMAIL, password: PASSWORD });
    const cookie = cookieFrom(res);
    const out = await app.inject({ method: "POST", url: "/v1/auth/logout", headers: { cookie } });
    expect(out.statusCode).toBe(204);
    const me = await app.inject({ method: "GET", url: "/v1/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(401); // the old cookie no longer works, even if someone kept a copy
    await app.close();
  });

  test("5 wrong passwords lock the account for a while, even with the right password", async () => {
    const app = await makeApp();
    for (let i = 0; i < 5; i++) {
      expect((await login(app, { email: EMAIL, password: "wrong-password-" + i })).statusCode).toBe(401);
    }
    const locked = await login(app, { email: EMAIL, password: PASSWORD });
    expect(locked.statusCode).toBe(429);
    expect(Number(locked.headers["retry-after"])).toBeGreaterThan(0);
    expect(locked.json().error.code).toBe("too_many_attempts");
    await app.close();
  });
});
