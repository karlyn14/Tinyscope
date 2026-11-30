import { buildApp } from "./app.js";
import { UserStore } from "./auth/users.js";
import { ApiKeyStore } from "./keys/apikeys.js";

const port = Number(process.env.PORT ?? 8080);

// TEMPORARY bootstrap until M2 adds SQLite and a first-run CLI:
// the admin account is created from environment variables on every start.
const users = new UserStore();
const { ADMIN_EMAIL, ADMIN_PASSWORD, INGEST_API_KEY } = process.env;
if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  await users.create(ADMIN_EMAIL, ADMIN_PASSWORD);
  console.log(`Admin account ready for ${ADMIN_EMAIL}`);
} else {
  console.warn("ADMIN_EMAIL / ADMIN_PASSWORD not set: nobody will be able to sign in.");
}

// Optional: a fixed development key so you do not need a new one after every restart.
const keys = new ApiKeyStore();
if (INGEST_API_KEY) {
  const rec = keys.importKey("env-key", INGEST_API_KEY);
  console.log(`Ingest key loaded from INGEST_API_KEY (${rec.prefix}...)`);
}

const app = buildApp({ users, keys, secureCookie: process.env.NODE_ENV === "production" });

await app.listen({ port, host: "127.0.0.1" });
console.log(`TinyScope server listening on http://127.0.0.1:${port}`);
