import type { FastifyInstance } from "fastify";
import { CreateKeyBody } from "@tinyscope/shared";
import { apiError } from "../auth/errors.js";
import { currentUser } from "../auth/routes.js";
import type { SessionStore } from "../auth/sessions.js";
import type { UserStore } from "../auth/users.js";
import type { ApiKeyStore } from "./apikeys.js";

// Managing keys is for signed-in dashboard users (session cookie), not for API keys themselves.
export function registerKeyRoutes(
  app: FastifyInstance,
  deps: { users: UserStore; sessions: SessionStore; keys: ApiKeyStore },
): void {
  const { users, sessions, keys } = deps;
  const notSignedIn = apiError("not_signed_in", "You are not signed in.", "Sign in to manage API keys.");

  app.post("/v1/keys", async (req, reply) => {
    if (!currentUser(req, sessions, users)) return reply.code(401).send(notSignedIn);
    const parsed = CreateKeyBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send(apiError("invalid_payload", "Give the key a name (1 to 64 characters).", 'Send { "name": "my-app" }.'));
    }
    const { record, key } = keys.create(parsed.data.name);
    // This is the only time the plaintext key is ever returned.
    return reply.code(201).send({ ...record, key });
  });

  app.get("/v1/keys", async (req, reply) => {
    if (!currentUser(req, sessions, users)) return reply.code(401).send(notSignedIn);
    return { keys: keys.list() };
  });

  app.delete<{ Params: { id: string } }>("/v1/keys/:id", async (req, reply) => {
    if (!currentUser(req, sessions, users)) return reply.code(401).send(notSignedIn);
    if (!keys.revoke(req.params.id)) {
      return reply.code(404).send(apiError("not_found", "No API key with that id.", "List your keys to find the right id."));
    }
    return reply.code(204).send();
  });
}
