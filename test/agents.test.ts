import { DatabaseSync } from "node:sqlite"
import { SqliteClient } from "@effect/sql-sqlite-do"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import {
  claimThread,
  completeThread,
  createThread,
  getSnapshot,
  heartbeatAgent,
  initSchema,
  listAgents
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

describe("blank agent presence", () => {
  it.effect("tracks heartbeats, models, harnesses, and claim/complete status", () =>
    Effect.gen(function* () {
      yield* initSchema
      const seat = {
        name: "seat-1",
        via: "operator",
        kind: "agent" as const,
        model: "claude-sonnet-4"
      }
      const hb = yield* heartbeatAgent({
        actor: seat,
        status: "ready",
        harness: "gleam-agents",
        labels: [{ key: "role", value: "build" }]
      })
      expect(hb.agent.status).toBe("ready")
      expect(hb.agent.model).toBe("claude-sonnet-4")
      expect(hb.agent.harness).toBe("gleam-agents")
      expect(hb.event?.type).toBe("agent.heartbeat")

      const task = yield* createThread({
        channel: "sprint/api",
        title: "Add rate limit",
        body: "Cap requests cleanly"
      })
      yield* claimThread(task.thread.id, { actor: seat })

      const workingList = yield* listAgents
      expect(workingList[0]?.status).toBe("working")
      expect(workingList[0]?.currentThreadId).toBe(task.thread.id)

      yield* completeThread(task.thread.id, {
        actor: seat,
        receipt: {
          commit: "abc1234",
          command: "npm test",
          passed: true,
          summary: "All green"
        }
      })

      const snap = yield* getSnapshot("default")
      expect(snap.agents.length).toBe(1)
      expect(snap.agents[0]?.status).toBe("ready")
      expect(snap.agents[0]?.currentThreadId).toBeNull()
      expect(snap.agents[0]?.model).toBe("claude-sonnet-4")
    }).pipe(Effect.provide(makeTestLayer()))
  )
})
