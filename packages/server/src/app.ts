import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { IngestBatch, LIMITS } from "@tinyscope/shared";

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: LIMITS.MAX_BODY_BYTES });

  // Every error leaves the API in the same shape: { error: { code, message, hint } }.
  app.setErrorHandler((err: FastifyError, _req, reply) => {
    const status = typeof err.statusCode === "number" ? err.statusCode : 500;
    if (status >= 500) {
      app.log.error(err);
      return reply.code(500).send({
        error: { code: "internal_error", message: "Something went wrong on our side.", hint: "Retry in a moment." },
      });
    }
    return reply.code(status).send({
      error: {
        code: status === 413 ? "payload_too_large" : "bad_request",
        message: err.message,
        hint: status === 413 ? `Send at most ${LIMITS.MAX_BODY_BYTES} bytes per request.` : "Check that the body is valid JSON.",
      },
    });
  });

  app.get("/healthz", async () => ({ status: "ok" }));

  app.post("/v1/ingest", async (req, reply) => {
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
    // M3: append to the WAL and fsync BEFORE replying 202.
    // Until then this endpoint only validates, so 202 does NOT mean "durable" yet.
    return reply.code(202).send({ accepted: parsed.data.events.length });
  });

  return app;
}
