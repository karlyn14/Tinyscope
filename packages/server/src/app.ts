import type { Readable } from "node:stream";
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";
import { IngestBatch, LIMITS } from "@tinyscope/shared";
import { apiError, httpError } from "./auth/errors.js";
import { registerAuthRoutes } from "./auth/routes.js";
import { SessionStore } from "./auth/sessions.js";
import { UserStore } from "./auth/users.js";
import { limitedGunzip } from "./gzip.js";
import { ApiKeyStore, type ApiKeyRecord } from "./keys/apikeys.js";
import { TokenBucketLimiter } from "./keys/ratelimit.js";
import { registerKeyRoutes } from "./keys/routes.js";

declare module "fastify" {
  interface FastifyRequest {
    /** Set by the ingest auth hook once the API key has been checked. */
    apiKey?: ApiKeyRecord;
  }
}

export interface AppOptions {
  users?: UserStore;
  sessions?: SessionStore;
  keys?: ApiKeyStore;
  /** Set true behind HTTPS so the session cookie is only sent over secure connections. */
  secureCookie?: boolean;
  /** Per-API-key ingest limit, counted in events. Defaults: burst 20,000, refill 5,000 per second. */
  rateLimit?: { capacity?: number; refillPerSecond?: number; now?: () => number };
}

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m ? m[1]! : null;
}

export function buildApp(opts: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: LIMITS.MAX_BODY_BYTES });
  const users = opts.users ?? new UserStore();
  const sessions = opts.sessions ?? new SessionStore();
  const keys = opts.keys ?? new ApiKeyStore();
  const limiter = new TokenBucketLimiter(
    opts.rateLimit?.capacity ?? 20_000,
    opts.rateLimit?.refillPerSecond ?? 5_000,
    opts.rateLimit?.now,
  );

  // Every error leaves the API in the same shape: { error: { code, message, hint } }.
  app.setErrorHandler((err: FastifyError, _req, reply) => {
    const status = typeof err.statusCode === "number" ? err.statusCode : 500;
    if (status >= 500) {
      app.log.error(err);
      return reply.code(500).send({
        error: { code: "internal_error", message: "Something went wrong on our side.", hint: "Retry in a moment." },
      });
    }
    const e = err as FastifyError & { apiCode?: string; apiHint?: string };
    return reply.code(status).send({
      error: {
        code: e.apiCode ?? (status === 413 ? "payload_too_large" : "bad_request"),
        message: err.message,
        hint:
          e.apiHint ??
          (status === 413 ? `Send at most ${LIMITS.MAX_BODY_BYTES} bytes per request.` : "Check that the body is valid JSON."),
      },
    });
  });

  app.get("/healthz", async () => ({ status: "ok" }));

  registerAuthRoutes(app, { users, sessions, secureCookie: opts.secureCookie ?? false });
  registerKeyRoutes(app, { users, sessions, keys });

  // Runs in onRequest, i.e. BEFORE the body is read or parsed, so an unauthenticated
  // caller cannot make us spend CPU or memory on their payload.
  const authenticate = async (req: FastifyRequest, reply: FastifyReply) => {
    const token = bearerToken(req.headers.authorization);
    const record = token ? keys.verify(token) : null;
    if (!record) {
      return reply
        .code(401)
        .header("www-authenticate", 'Bearer realm="tinyscope"')
        .send(
          apiError(
            "invalid_api_key",
            "Missing or invalid API key.",
            'Send it as "Authorization: Bearer <key>". Create a key in the dashboard.',
          ),
        );
    }
    req.apiKey = record;
  };

  // Runs after authentication and before the body is parsed. Understands "Content-Encoding: gzip"
  // with a hard cap on the decompressed size; any other encoding is refused.
  const decodeBody = async (req: FastifyRequest, _reply: FastifyReply, payload: Readable) => {
    const encoding = String(req.headers["content-encoding"] ?? "identity").trim().toLowerCase();
    if (encoding === "" || encoding === "identity") return payload;
    if (encoding === "gzip" || encoding === "x-gzip") return limitedGunzip(payload, LIMITS.MAX_BODY_BYTES);
    throw httpError(
      415,
      "unsupported_encoding",
      `Content-Encoding "${encoding}" is not supported.`,
      "Send the body uncompressed or with Content-Encoding: gzip.",
    );
  };

  app.post("/v1/ingest", { onRequest: authenticate, preParsing: decodeBody }, async (req, reply) => {
    const parsed = IngestBatch.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "invalid_payload",
          message: "The batch did not match the expected format.",
          hint: `Send { "events": [...] } with 1 to ${LIMITS.MAX_EVENTS_PER_BATCH} valid events.`,
          issues: parsed.error.issues.slice(0, 10).map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
      });
    }

    // Rate limit per key, charged one token per event.
    const verdict = limiter.take(req.apiKey!.id, parsed.data.events.length);
    if (!verdict.allowed) {
      return reply
        .code(429)
        .header("retry-after", String(verdict.retryAfterSeconds))
        .send(
          apiError(
            "rate_limited",
            "You are sending events faster than this key\u2019s limit allows.",
            `Wait ${verdict.retryAfterSeconds} second(s) and retry. The SDK backs off automatically.`,
          ),
        );
    }

    // M3: append to the WAL and fsync BEFORE replying 202.
    // Until then this endpoint only validates, so 202 does NOT mean "durable" yet.
    return reply.code(202).send({ accepted: parsed.data.events.length });
  });

  return app;
}
