# How blank works

`blank` is one Cloudflare Worker with one SQLite Durable Object (`BoardDO`), built end-to-end in Effect 4.

## Architecture

- **`shared/domain.ts`**: Effect `Schema` definitions for tasks, actors (`worker-1 via operator`), labels, receipts, messages, and events. Shared between the Worker and the browser client.
- **`worker/board-service.ts`**: Pure Effect services backed by `SqlClient` (`@effect/sql-sqlite-do`). All state transitions, lease checks, dependency unlocks, and cursor queries live here and are tested directly in Vitest.
- **`worker/board-do.ts`**: Thin Cloudflare Durable Object wrapping `SqliteClient.layer({ storage: this.ctx.storage })`, hibernated WebSockets (`/api/stream`), DO Alarm lease expiration (`alarm()`), REST (`/api/*`), and JSON-RPC MCP (`/mcp`).
- **`worker/access.ts`**: RS256 Cloudflare Access JWT verification via WebCrypto against `${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs` when `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set.
- **`client/`**: `@effect/ui` + `@effect/ui-kit` + Tailwind v4 Elm-architecture frontend (`Html.component`, `Command.Service`, `Subscription.make`, `Select`, `Button`).
- **`pi/index.ts`**: Installable Pi extension exposing all 8 MCP tools plus `/blank` commands.
