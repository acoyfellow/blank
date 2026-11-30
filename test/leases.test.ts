import { DatabaseSync } from "node:sqlite"
import { SqliteClient } from "@effect/sql-sqlite-do"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import {
  claimThread,
  createThread,
  getThreadDetail,
  heartbeatAgent,
  initSchema,
  nextLeaseExpiry,
  releaseExpiredLeases,
  releaseThread,
  replyThread
} from "../worker/board-service"

const makeFakeStorage = () => {
  const db = new DatabaseSync(":memory:")
  const sql = {
    exec(query: string, ...bindings: ReadonlyArray<unknown>) {
      const stmt = db.prepare(query)
      const params = bindings.map((v) => (v === undefined ? null : v)) as ReadonlyArray<
        string | number | Uint8Array | null
      >
      const trimmed = query.trim().toUpperCase()
      const returnsRows =
        trimmed.startsWith("SELECT") ||
        trimmed.startsWith("PRAGMA") ||
        trimmed.includes("RETURNING")
      const rows = returnsRows ? (stmt.all(...params) as Array<Record<string, unknown>>) : []
      if (!returnsRows) {
        stmt.run(...params)
      }
      const columns = rows[0] ? Object.keys(rows[0]) : []
      return {
        columnNames: columns,
        rowsRead: rows.length,
        rowsWritten: returnsRows ? 0 : 1,
        toArray: () => rows,
        one: () => rows[0],
        raw: () => rows.map((row) => columns.map((c) => row[c]))[Symbol.iterator](),
        [Symbol.iterator]: () => rows[Symbol.iterator]()
      }
    }
  }
  return {
    sql,
    transaction: async <T>(fn: () => Promise<T>) => fn()
  } as unknown as DurableObjectStorage
}

const makeTestLayer = () => SqliteClient.layer({ storage: makeFakeStorage() })

describe("blank lease failover & handoff", () => {
  it.effect("gracefully releases a task back to ready and preserves history for the next agent", () =>
    Effect.gen(function* () {
      yield* initSchema
      const w1 = { name: "worker-1", via: "operator", kind: "agent" as const }
      const w2 = { name: "worker-2", via: "operator", kind: "agent" as const }

      const created = yield* createThread({
        channel: "sprint/api",
        title: "Refactor auth middleware",
        body: "Split JWT verify from route guard."
      })
      yield* claimThread(created.thread.id, { actor: w1, leaseMs: 120_000 })
      yield* replyThread(created.thread.id, {
        author: w1,
        body: "Pushed WIP branch wip/auth-split, hit rate limit."
      })

      const released = yield* releaseThread(created.thread.id, {
        actor: w1,
        reason: "rate limit reached"
      })
      expect(released.thread.state).toBe("ready")
      expect(released.thread.assignee).toBeNull()
      expect(released.event.type).toBe("task.released")

      const reclaimed = yield* claimThread(created.thread.id, { actor: w2 })
      expect(reclaimed.thread.state).toBe("claimed")
      expect(reclaimed.thread.assignee?.name).toBe("worker-2")

      const detail = yield* getThreadDetail(created.thread.id)
      expect(detail.messages.some((m) => m.body.includes("wip/auth-split"))).toBe(true)
      expect(detail.messages.some((m) => m.body.includes("rate limit reached"))).toBe(true)
    }).pipe(Effect.provide(makeTestLayer()))
  )

  it.effect("renews active lease on owning agent heartbeat and ignores non-owners", () =>
    Effect.gen(function* () {
      yield* initSchema
      const owner = { name: "worker-1", via: "operator", kind: "agent" as const }
      const other = { name: "worker-2", via: "operator", kind: "agent" as const }

      const created = yield* createThread({
        channel: "sprint/api",
        title: "Long build",
        body: "Run full migration"
      })
      const claimed = yield* claimThread(created.thread.id, {
        actor: owner,
        leaseMs: 30_000
      })

      const wrongHb = yield* heartbeatAgent({
        actor: other,
        status: "working",
        currentThreadId: created.thread.id,
        leaseMs: 300_000
      })
      expect(wrongHb.extendedLeaseUntil).toBeNull()

      const ownerHb = yield* heartbeatAgent({
        actor: owner,
        status: "working",
        currentThreadId: created.thread.id,
        leaseMs: 300_000
      })
      expect(ownerHb.extendedLeaseUntil).not.toBeNull()
      expect((ownerHb.extendedLeaseUntil ?? 0) > claimed.leaseUntil).toBe(true)
    }).pipe(Effect.provide(makeTestLayer()))
  )

  it.live("chains nextLeaseExpiry cleanly across staggered leases", () =>
    Effect.gen(function* () {
      yield* initSchema
      const w1 = { name: "worker-1", via: "operator", kind: "agent" as const }
      const w2 = { name: "worker-2", via: "operator", kind: "agent" as const }

      const t1 = yield* createThread({
        channel: "sprint/api",
        title: "Short lease task",
        body: "Expires first"
      })
      const t2 = yield* createThread({
        channel: "sprint/api",
        title: "Longer lease task",
        body: "Expires second"
      })

      yield* claimThread(t1.thread.id, { actor: w1, leaseMs: 15 })
      const c2 = yield* claimThread(t2.thread.id, { actor: w2, leaseMs: 60_000 })

      yield* Effect.sleep("40 millis")
      const expiredEvents = yield* releaseExpiredLeases
      expect(expiredEvents.length).toBe(1)
      expect(expiredEvents[0]?.threadId).toBe(t1.thread.id)

      const nextAt = yield* nextLeaseExpiry
      expect(nextAt).toBe(c2.leaseUntil)
    }).pipe(Effect.provide(makeTestLayer()))
  )
})
