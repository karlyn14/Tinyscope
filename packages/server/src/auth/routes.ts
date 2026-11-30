import type { FastifyInstance, FastifyRequest } from "fastify";
import { LoginBody } from "@tinyscope/shared";
import { apiError } from "./errors.js";
import { FailureLimiter } from "./limiter.js";
import type { SessionStore } from "./sessions.js";
import type { UserStore } from "./users.js";

export const SESSION_COOKIE = "tinyscope_session";

interface AuthDeps {
  users: UserStore;
  sessions: SessionStore;
  secureCookie: boolean;
}

function readCookie(req: FastifyRequest, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** The signed-in user for this request (from the session cookie), or undefined. */
export function currentUser(req: FastifyRequest, sessions: SessionStore, users: UserStore) {
  const sid = readCookie(req, SESSION_COOKIE);
  const userId = sid ? sessions.get(sid) : null;
  return userId ? users.findById(userId) : undefined;
}

export function registerAuthRoutes(app: FastifyInstance, deps: AuthDeps): void {
  const { users, sessions } = deps;
  // Two limiters: one per email (guessing one account) and one per IP (trying many accounts).
  const byEmail = new FailureLimiter(5, 15 * 60 * 1000);
  const byIp = new FailureLimiter(20, 15 * 60 * 1000);

  const cookie = (value: string, maxAgeSeconds: number) =>
    `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}` +
    (deps.secureCookie ? "; Secure" : "");

  app.post("/v1/auth/login", async (req, reply) => {
    const parsed = LoginBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send(apiError("invalid_payload", "Enter an email address and a password.", "Both fields are required."));
    }
    const { email, password } = parsed.data;
    const emailKey = email.toLowerCase();

    const wait = Math.max(byIp.retryAfterSeconds(req.ip), byEmail.retryAfterSeconds(emailKey));
    if (wait > 0) {
      return reply
        .code(429)
        .header("retry-after", String(wait))
        .send(
          apiError(
            "too_many_attempts",
            `Too many failed sign-in attempts. Try again in ${Math.ceil(wait / 60)} minute(s).`,
            "Wait a little, then try again.",
          ),
        );
    }

    const user = await users.verify(email, password);
    if (!user) {
      byIp.recordFailure(req.ip);
      byEmail.recordFailure(emailKey);
      // Same message whether the email exists or not, so it can't be used to find accounts.
      return reply
        .code(401)
        .send(apiError("invalid_credentials", "Email or password is incorrect.", "Check both and try again."));
    }

    byEmail.reset(emailKey);
    const sessionId = sessions.create(user.id);
    reply.header("set-cookie", cookie(sessionId, Math.floor(sessions.ttlMs / 1000)));
    return { user: { email: user.email } };
  });

  app.get("/v1/auth/me", async (req, reply) => {
    const user = currentUser(req, sessions, users);
    if (!user) {
      return reply.code(401).send(apiError("not_signed_in", "You are not signed in.", "Sign in to continue."));
    }
    return { user: { email: user.email } };
  });

  app.post("/v1/auth/logout", async (req, reply) => {
    const sid = readCookie(req, SESSION_COOKIE);
    if (sid) sessions.destroy(sid);
    reply.header("set-cookie", cookie("", 0));
    return reply.code(204).send();
  });
}
