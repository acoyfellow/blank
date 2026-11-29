import { DatabaseSync } from "node:sqlite"
import { SqliteClient } from "@effect/sql-sqlite-do"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import {
  BoardConflictError,
  BoardValidationError,
  HUMAN_DEFAULT,
  askHuman,
  claimNextReady,
  claimThread,
  completeThread,
  createThread,
  eventsSince,
  getSnapshot,
  getThreadDetail,
  initSchema,
  releaseExpiredLeases,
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

const worker1 = { name: "worker-1", via: "ada", kind: "agent" as const }
const worker2 = { name: "worker-2", via: "ada", kind: "agent" as const }

describe("blank board-service", () => {
  it.live("claims once, blocks double-claims, and re-queues on lease expiry", () =>
    Effect.gen(function* () {
      yield* initSchema
      const created = yield* createThread({
        channel: "sprint/api",
        title: "Cap requests",
        body: "Enforce 50 request limit",
        labels: [{ key: "role", value: "build" }]
      })
      expect(created.thread.state).toBe("ready")

      const claimed = yield* claimThread(created.thread.id, {
        actor: worker1,
        leaseMs: 50
      })
      expect(claimed.thread.state).toBe("claimed")
      expect(claimed.thread.assignee?.name).toBe("worker-1")

      const conflict = yield* claimThread(created.thread.id, {
        actor: worker2,
        leaseMs: 60000
      }).pipe(Effect.flip)
      expect(conflict).toBeInstanceOf(BoardConflictError)

      yield* Effect.sleep("70 millis")
      const expired = yield* releaseExpiredLeases
      expect(expired.length).toBe(1)
      expect(expired[0]?.type).toBe("task.expired")

      const detail = yield* getThreadDetail(created.thread.id)
      expect(detail.thread.state).toBe("ready")
      expect(detail.thread.assignee).toBeNull()
    }).pipe(Effect.provide(makeTestLayer()))
  )

  it.effect("moves to needs-you and resumes on human reply with monotonic cursor", () =>
    Effect.gen(function* () {
      yield* initSchema
      const created = yield* createThread({
        channel: "sprint/api",
        title: "Choose cache TTL",
        body: "Keep 60s SWR or bump to 5m?"
      })
      yield* claimThread(created.thread.id, { actor: worker2 })
      const asked = yield* askHuman(created.thread.id, {
        actor: worker2,
        question: "Keep 60s SWR?"
      })
      expect(asked.thread.state).toBe("needs-you")
      expect(asked.event.type).toBe("task.needs_you")

      const answered = yield* replyThread(created.thread.id, {
        author: HUMAN_DEFAULT,
        body: "Yes, keep 60s SWR."
      })
      expect(answered.thread.state).toBe("claimed")
      expect(answered.thread.needsYouReason).toBeNull()
      expect(answered.event.type).toBe("task.unblocked")

      const afterAsk = yield* eventsSince(asked.event.seq, created.thread.id)
      expect(afterAsk.length).toBe(1)
      expect(afterAsk[0]?.type).toBe("task.unblocked")
    }).pipe(Effect.provide(makeTestLayer()))
  )

  it.effect("unlocks dependent tasks only when all dependencies complete with receipts", () =>
    Effect.gen(function* () {
      yield* initSchema
      const a = yield* createThread({
        channel: "terraloop/blank",
        title: "Build A",
        body: "Step A",
        labels: [{ key: "role", value: "build" }]
      })
      const b = yield* createThread({
        channel: "terraloop/blank",
        title: "Build B",
        body: "Step B",
        labels: [{ key: "role", value: "build" }]
      })
      const review = yield* createThread({
        channel: "terraloop/blank",
        title: "Final review",
        body: "Check A and B",
        labels: [{ key: "role", value: "review" }],
        dependsOn: [a.thread.id, b.thread.id]
      })
      expect(review.thread.state).toBe("blocked")

      const noneReady = yield* claimNextReady(worker2, "terraloop/blank", {
        key: "role",
        value: "review"
      })
      expect(noneReady).toBeNull()

      yield* completeThread(a.thread.id, {
        actor: worker1,
        receipt: { commit: "111aaaa", command: "npm test", passed: true, summary: "A ok" }
      })
      const stillBlocked = yield* getThreadDetail(review.thread.id)
      expect(stillBlocked.thread.state).toBe("blocked")

      const doneB = yield* completeThread(b.thread.id, {
        actor: worker1,
        receipt: { commit: "222bbbb", command: "npm test", passed: true, summary: "B ok" }
      })
      expect(doneB.unlocked.length).toBe(1)
      expect(doneB.unlocked[0]?.threadId).toBe(review.thread.id)

      const nowReady = yield* claimNextReady(worker2, "terraloop/blank", {
        key: "role",
        value: "review"
      })
      expect(nowReady?.thread.id).toBe(review.thread.id)

      const snap = yield* getSnapshot("default")
      expect(snap.seq).toBeGreaterThanOrEqual(7)
    }).pipe(Effect.provide(makeTestLayer()))
  )

  it.effect("rejects oversized titles and replies with BoardValidationError", () =>
    Effect.gen(function* () {
      yield* initSchema
      const badTitle = yield* createThread({
        channel: "sprint/api",
        title: "x".repeat(181),
        body: "valid body"
      }).pipe(Effect.flip)
      expect(badTitle).toBeInstanceOf(BoardValidationError)

      const valid = yield* createThread({
        channel: "sprint/api",
        title: "Valid task",
        body: "Valid body"
      })
      const badReply = yield* replyThread(valid.thread.id, {
        author: HUMAN_DEFAULT,
        body: "y".repeat(4001)
      }).pipe(Effect.flip)
      expect(badReply).toBeInstanceOf(BoardValidationError)
    }).pipe(Effect.provide(makeTestLayer()))
  )
})
