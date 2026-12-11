import { Effect, Schema } from "effect"
import { SqlClient } from "effect/sql/SqlClient"
import { BoardConflictError, BoardNotFoundError, BoardValidationError } from "./board-service"
import {
  type KeyPrincipal,
  type KeyRole,
  type ParsedKey,
  KeyRole as KeyRoleSchema,
  constantTimeEqual,
  formatKey,
  generateKey,
  hashSecret,
  isValidAgentName
} from "./keys"

const KeyRow = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  role: KeyRoleSchema,
  secret_hash: Schema.String,
  created_at: Schema.Number,
  last_used_at: Schema.NullOr(Schema.Number),
  revoked_at: Schema.NullOr(Schema.Number)
})
type KeyRow = typeof KeyRow.Type
const decodeKeyRows = Schema.decodeUnknownSync(Schema.Array(KeyRow))

export interface KeySummary {
  readonly id: string
  readonly name: string
  readonly role: KeyRole
  readonly createdAt: number
  readonly lastUsedAt: number | null
  readonly revokedAt: number | null
}

export interface MintedKey extends KeySummary {
  readonly key: string
}

const toSummary = (row: KeyRow): KeySummary => ({
  id: row.id,
  name: row.name,
  role: row.role,
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
  revokedAt: row.revoked_at
})

export const initKeySchema = Effect.gen(function* () {
  const sql = yield* SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS board_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      secret_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER,
      revoked_at INTEGER
    )
  `
})

export const boardIsLocked = Effect.gen(function* () {
  const sql = yield* SqlClient
  const rows = yield* sql`SELECT COUNT(*) AS n FROM board_keys`
  const first = rows[0] as { n?: number } | undefined
  return (first?.n ?? 0) > 0
})

const insertKey = (board: string, name: string, role: KeyRole) =>
  Effect.gen(function* () {
    if (!isValidAgentName(name)) {
      return yield* new BoardValidationError({
        message: "key name must match [a-zA-Z0-9_.-]{1,40}"
      })
    }
    const sql = yield* SqlClient
    const active = decodeKeyRows(
      yield* sql`SELECT * FROM board_keys WHERE name = ${name} AND revoked_at IS NULL`
    )
    if (active.length > 0) {
      return yield* new BoardConflictError({ message: `an active key named ${name} already exists` })
    }
    const parsed = generateKey(board)
    const now = Date.now()
    const secretHash = yield* Effect.promise(() => hashSecret(parsed.secret))
    yield* sql`
      INSERT INTO board_keys (id, name, role, secret_hash, created_at, last_used_at, revoked_at)
      VALUES (${parsed.keyId}, ${name}, ${role}, ${secretHash}, ${now}, ${null}, ${null})
    `
    const minted: MintedKey = {
      id: parsed.keyId,
      name,
      role,
      createdAt: now,
      lastUsedAt: null,
      revokedAt: null,
      key: formatKey(parsed)
    }
    return minted
  })

export const claimBoard = (board: string, name: string) =>
  Effect.gen(function* () {
    if (yield* boardIsLocked) {
      return yield* new BoardConflictError({ message: "board is already claimed" })
    }
    return yield* insertKey(board, name, "owner")
  })

export const mintKey = (board: string, name: string, role: KeyRole) => insertKey(board, name, role)

export const listKeys = Effect.gen(function* () {
  const sql = yield* SqlClient
  const rows = decodeKeyRows(yield* sql`SELECT * FROM board_keys ORDER BY created_at ASC`)
  return rows.map(toSummary)
})

export const revokeKey = (keyId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const rows = decodeKeyRows(yield* sql`SELECT * FROM board_keys WHERE id = ${keyId} LIMIT 1`)
    const row = rows[0]
    if (!row) return yield* new BoardNotFoundError({ id: keyId })
    if (row.role === "owner") {
      const owners = decodeKeyRows(
        yield* sql`SELECT * FROM board_keys WHERE role = ${"owner"} AND revoked_at IS NULL`
      )
      if (owners.length <= 1 && row.revoked_at === null) {
        return yield* new BoardConflictError({ message: "cannot revoke the last owner key" })
      }
    }
    const now = Date.now()
    yield* sql`UPDATE board_keys SET revoked_at = ${now} WHERE id = ${keyId} AND revoked_at IS NULL`
    return toSummary({ ...row, revoked_at: row.revoked_at ?? now })
  })

export const authenticateKey = (parsed: ParsedKey) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const rows = decodeKeyRows(
      yield* sql`SELECT * FROM board_keys WHERE id = ${parsed.keyId} LIMIT 1`
    )
    const row = rows[0]
    const presented = yield* Effect.promise(() => hashSecret(parsed.secret))
    if (!row || row.revoked_at !== null || !constantTimeEqual(row.secret_hash, presented)) {
      return null
    }
    yield* sql`UPDATE board_keys SET last_used_at = ${Date.now()} WHERE id = ${row.id}`
    const principal: KeyPrincipal = { kind: "key", keyId: row.id, name: row.name, role: row.role }
    return principal
  })
