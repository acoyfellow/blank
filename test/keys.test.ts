import { DatabaseSync } from "node:sqlite"
import { SqliteClient } from "@effect/sql-sqlite-do"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { BoardConflictError } from "../worker/board-service"
import { authenticateKey, boardIsLocked, claimBoard, initKeySchema, mintKey, revokeKey } from "../worker/key-store"
import {
  bindActorFields,
  constantTimeEqual,
  parseKey,
  requiresOwnership,
  restAllowed,
  toolAllowed
} from "../worker/keys"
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

const worker = { kind: "key" as const, keyId: "aaaaaaaaaaaa", name: "ds-1", role: "worker" as const }
const lead = { ...worker, role: "lead" as const }

describe("board keys", () => {
  it.live("locks the board on claim, authenticates, and rejects revoked or forged keys", () =>
    Effect.gen(function* () {
      yield* initKeySchema
      expect(yield* boardIsLocked).toBe(false)
      const owner = yield* claimBoard("swarm", "jordan")
      expect(owner.role).toBe("owner")
      expect(yield* boardIsLocked).toBe(true)
      const second = yield* claimBoard("swarm", "intruder").pipe(Effect.flip)
      expect(second).toBeInstanceOf(BoardConflictError)

      const minted = yield* mintKey("swarm", "ds-1", "worker")
      const parsed = parseKey(minted.key)
      expect(parsed?.board).toBe("swarm")
      const principal = yield* authenticateKey(parsed!)
      expect(principal?.name).toBe("ds-1")

      const forged = { ...parsed!, secret: "0".repeat(48) }
      expect(yield* authenticateKey(forged)).toBeNull()

      yield* revokeKey(minted.id)
      expect(yield* authenticateKey(parsed!)).toBeNull()

      const lastOwner = yield* revokeKey(owner.id).pipe(Effect.flip)
      expect(lastOwner).toBeInstanceOf(BoardConflictError)
    }).pipe(Effect.provide(makeTestLayer()))
  )

  it("compares strings in constant time", () => {
    expect(constantTimeEqual("abc123", "abc123")).toBe(true)
    expect(constantTimeEqual("", "")).toBe(true)
    expect(constantTimeEqual("abc123", "abc124")).toBe(false)
    expect(constantTimeEqual("abc123", "abc12")).toBe(false)
    expect(constantTimeEqual("abc12", "abc123")).toBe(false)
    expect(constantTimeEqual("abc", "xyz")).toBe(false)
  })

  it("rejects malformed keys", () => {
    expect(parseKey("blk.swarm.zz.yy")).toBeNull()
    expect(parseKey("nope")).toBeNull()
  })

  it("rejects a key with the wrong prefix", () => {
    expect(parseKey("xyz.swarm.aaaaaaaaaaaa." + "a".repeat(48))).toBeNull()
  })

  it("scopes worker and lead tools", () => {
    expect(toolAllowed(worker, "blank_task_create")).toBe(false)
    expect(toolAllowed(lead, "blank_task_create")).toBe(true)
    expect(toolAllowed(worker, "blank_task_claim")).toBe(true)
    expect(requiresOwnership(worker, "blank_task_complete")).toBe(true)
    expect(requiresOwnership(lead, "blank_task_complete")).toBe(false)
  })

  it("lets a lead create tasks but not mint keys", () => {
    expect(toolAllowed(lead, "blank_task_create")).toBe(true)
    expect(restAllowed(lead, "POST", "/api/keys")).toBe(false)
  })

  it("limits keys to read-only REST plus MCP", () => {
    expect(restAllowed(worker, "POST", "/mcp")).toBe(true)
    expect(restAllowed(worker, "GET", "/api/snapshot")).toBe(true)
    expect(restAllowed(worker, "POST", "/api/demo/clear")).toBe(false)
    expect(restAllowed(worker, "POST", "/api/threads/t1/complete")).toBe(false)
  })

  it("binds actor identity to the key, ignoring spoofed names", () => {
    const bound = bindActorFields(
      { threadId: "t1", actor: { name: "jordan", via: "human", kind: "human", model: "deepseek" } },
      worker
    )
    expect(bound.actor).toEqual({ name: "ds-1", via: "blank-key", kind: "agent", model: "deepseek" })
  })
})
