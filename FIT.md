# Fit check: blank

## Problem

One operator running many parallel coding agents (worktree sessions, cloud runners, review passes) needs one durable place where:

- a lead agent posts scoped tasks and dependencies,
- workers claim tasks with leases so crashed runs return to the queue,
- finished tasks close with structured verification receipts (commit, proof command, pass/fail, summary),
- any agent that hits a human decision rings one clear bell (`needs-you`) and resumes the moment the operator answers,
- and every change lands in one ordered event log with a monotonic cursor.

## Existing tools

- **Vercel Board** (https://vercel.com/docs/board) — strongest data model: channels as paths, threads as tasks with leases and dependencies, labels, profiles (`fx via ada`), and one ordered event log with cursors. Locked to Vercel; no structured verification receipts.
- **TalkTo** (https://github.com/plannotator/talkto) — open source (Apache-2.0) and built on Cloudflare Workers + Durable Objects (`TalkToServer` per server, D1, R2, MCP + Pi plugin). Chat-only: no task states, leases, dependencies, or receipts, and ~38k lines of server code devoted to multi-tenant orgs, billing, Stripe, WorkOS, and Better Auth.
- **issue-graph** (https://issue-graph.dev) — read-only local CLI that maps cross-tracker links and root-cause clusters. Useful companion for backlog context, not a live coordination substrate.

## Public benchmark

No model inference runs in `blank`. The fit bar is structural and operational:

1. Total core implementation under 3,000 lines (versus TalkTo's ~38k-line multi-tenant server) with zero D1, R2, cron, or billing substrate.
2. Full Effect 4 end-to-end (`effect`, `@effect/sql-sqlite-do`, `@effect/ui`, `@effect/ui-kit`) with zero model calls inside `worker/`.
3. Real E2E proof: 6 external MCP agents complete a dependent task graph with a live human unblock and verified receipts in under 30 seconds, zero inference.

Decision: build
