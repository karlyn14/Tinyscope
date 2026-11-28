# TinyScope

A reliable single-node telemetry ingestion and observability system.
Core focus: durability, recovery and backpressure.

## Packages
- `packages/shared`: wire-format schemas and limits (the contract between SDK and server)
- `packages/server`: ingest API (later: WAL, writer, SQLite, query, alerts)
- `packages/sdk`: client library (M6)
- `packages/dashboard`: React UI (sign-in page and quickstart now, full dashboard in M8)

## Run
```bash
corepack enable pnpm
pnpm install
pnpm test          # all tests
pnpm typecheck     # all packages
pnpm dev:server    # http://127.0.0.1:8080
pnpm dev:dashboard # http://localhost:5173 (needs the server running)
```

## Status
M0 done. M1a (ingest validation) done. Login (server and page) done. Next: API key auth, rate limits, gzip caps.

See `docs/user-journey.md` for the user journey.
