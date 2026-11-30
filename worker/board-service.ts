import { Data, Effect, Schema } from "effect"
import { SqlClient } from "effect/sql/SqlClient"
import {
  Actor,
  AgentPresence,
  AgentStatus,
  AskHumanInput,
  BoardEvent,
  BoardSnapshot,
  ChannelSummary,
  ClaimInput,
  CompleteInput,
  CreateThreadInput,
  HeartbeatInput,
  Label,
  Message,
  MessageKind,
  Receipt,
  ReleaseInput,
  ReplyInput,
  TaskState,
  Thread,
  ThreadDetail,
  formatActor
} from "../shared/domain"

export class BoardNotFoundError extends Data.TaggedError("BoardNotFoundError")<{
  readonly id: string
}> {}

export class BoardConflictError extends Data.TaggedError("BoardConflictError")<{
  readonly message: string
}> {}

export class BoardValidationError extends Data.TaggedError("BoardValidationError")<{
  readonly message: string
}> {}

const ActorJson = Schema.fromJsonString(Actor)
const NullableActorJson = Schema.fromJsonString(Schema.NullOr(Actor))
const LabelsJson = Schema.fromJsonString(Schema.Array(Label))
const StringsJson = Schema.fromJsonString(Schema.Array(Schema.String))
const NullableReceiptJson = Schema.fromJsonString(Schema.NullOr(Receipt))

const decodeActor = Schema.decodeUnknownSync(ActorJson)
const encodeActor = Schema.encodeSync(ActorJson)
const decodeNullableActor = Schema.decodeUnknownSync(NullableActorJson)
const encodeNullableActor = Schema.encodeSync(NullableActorJson)
const decodeLabels = Schema.decodeUnknownSync(LabelsJson)
const encodeLabels = Schema.encodeSync(LabelsJson)
const decodeStrings = Schema.decodeUnknownSync(StringsJson)
const encodeStrings = Schema.encodeSync(StringsJson)
const decodeNullableReceipt = Schema.decodeUnknownSync(NullableReceiptJson)
const encodeNullableReceipt = Schema.encodeSync(NullableReceiptJson)
const decodeState = Schema.decodeUnknownSync(TaskState)
const decodeMessageKind = Schema.decodeUnknownSync(MessageKind)

const ThreadRow = Schema.Struct({
  id: Schema.String,
  channel: Schema.String,
  title: Schema.String,
  state: Schema.String,
  labels_json: Schema.String,
  assignee_json: Schema.String,
  lease_until: Schema.NullOr(Schema.Number),
  depends_json: Schema.String,
  receipt_json: Schema.String,
  needs_you_reason: Schema.NullOr(Schema.String),
  message_count: Schema.Number,
  last_line: Schema.String,
  created_at: Schema.Number,
  updated_at: Schema.Number
})

const MessageRow = Schema.Struct({
  id: Schema.String,
  thread_id: Schema.String,
  author_json: Schema.String,
  body: Schema.String,
  kind: Schema.String,
  created_at: Schema.Number
})

const EventRow = Schema.Struct({
  seq: Schema.Number,
  type: Schema.String,
  channel: Schema.String,
  thread_id: Schema.NullOr(Schema.String),
  actor_json: Schema.String,
  summary: Schema.String,
  created_at: Schema.Number
})

const AgentRow = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  via: Schema.String,
  model: Schema.NullOr(Schema.String),
  harness: Schema.NullOr(Schema.String),
  status: Schema.String,
  labels_json: Schema.String,
  current_thread_id: Schema.NullOr(Schema.String),
  last_seen_at: Schema.Number
})

const SeqRow = Schema.Struct({
  seq: Schema.NullOr(Schema.Number)
})

const NextLeaseRow = Schema.Struct({
  next_at: Schema.NullOr(Schema.Number)
})
const decodeNextLeaseRows = Schema.decodeUnknownSync(Schema.Array(NextLeaseRow))

const decodeThreadRows = Schema.decodeUnknownSync(Schema.Array(ThreadRow))
const decodeMessageRows = Schema.decodeUnknownSync(Schema.Array(MessageRow))
const decodeEventRows = Schema.decodeUnknownSync(Schema.Array(EventRow))
const decodeAgentRows = Schema.decodeUnknownSync(Schema.Array(AgentRow))
const decodeSeqRows = Schema.decodeUnknownSync(Schema.Array(SeqRow))

export const HUMAN_DEFAULT: Actor = {
  name: "operator",
  via: "operator",
  kind: "human"
}

const DEFAULT_LEASE_MS = 10 * 60 * 1000
const AGENT_STALE_MS = 90 * 1000
const MAX_THREADS = 80
const MAX_TITLE_CHARS = 180
const MAX_BODY_CHARS = 4000

const toAgentPresence = (row: typeof AgentRow.Type, now: number): AgentPresence => {
  const stale = now - row.last_seen_at > AGENT_STALE_MS
  const status: AgentStatus = stale
    ? "offline"
    : row.status === "working"
    ? "working"
    : "ready"
  return {
    id: row.id,
    name: row.name,
    via: row.via,
    model: row.model,
    harness: row.harness,
    status,
    labels: decodeLabels(row.labels_json),
    currentThreadId: row.current_thread_id,
    lastSeenAt: row.last_seen_at
  }
}

const toThread = (row: typeof ThreadRow.Type): Thread => ({
  id: row.id,
  channel: row.channel,
  title: row.title,
  state: decodeState(row.state),
  labels: decodeLabels(row.labels_json),
  assignee: decodeNullableActor(row.assignee_json),
  leaseUntil: row.lease_until,
  dependsOn: decodeStrings(row.depends_json),
  receipt: decodeNullableReceipt(row.receipt_json),
  needsYouReason: row.needs_you_reason,
  messageCount: row.message_count,
  lastLine: row.last_line,
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

const toMessage = (row: typeof MessageRow.Type): Message => ({
  id: row.id,
  threadId: row.thread_id,
  author: decodeActor(row.author_json),
  body: row.body,
  kind: decodeMessageKind(row.kind),
  createdAt: row.created_at
})

const toEvent = (row: typeof EventRow.Type): BoardEvent => ({
  seq: row.seq,
  type: row.type,
  channel: row.channel,
  threadId: row.thread_id,
  actor: decodeActor(row.actor_json),
  summary: row.summary,
  createdAt: row.created_at
})

const makeId = (prefix: string): string =>
  `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`

const oneLine = (text: string): string => {
  const first = text.trim().split("\n")[0] ?? ""
  return first.length > 140 ? `${first.slice(0, 137)}...` : first
}

export const initSchema = Effect.gen(function* () {
  const sql = yield* SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS threads (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      title TEXT NOT NULL,
      state TEXT NOT NULL,
      labels_json TEXT NOT NULL,
      assignee_json TEXT NOT NULL,
      lease_until INTEGER,
      depends_json TEXT NOT NULL,
      receipt_json TEXT NOT NULL,
      needs_you_reason TEXT,
      message_count INTEGER NOT NULL DEFAULT 0,
      last_line TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `
  yield* sql`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      author_json TEXT NOT NULL,
      body TEXT NOT NULL,
      kind TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )
  `
  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, created_at)
  `
  yield* sql`
    CREATE TABLE IF NOT EXISTS events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      channel TEXT NOT NULL,
      thread_id TEXT,
      actor_json TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )
  `
  yield* sql`
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      via TEXT NOT NULL,
      model TEXT,
      harness TEXT,
      status TEXT NOT NULL,
      labels_json TEXT NOT NULL,
      current_thread_id TEXT,
      last_seen_at INTEGER NOT NULL
    )
  `
})

const agentKey = (actor: Actor): string => `${actor.name}@${actor.via}`

const touchAgentPresence = (
  actor: Actor,
  status: "ready" | "working",
  currentThreadId: string | null,
  now: number,
  harness?: string,
  labels?: ReadonlyArray<Label>
) =>
  Effect.gen(function* () {
    if (actor.kind !== "agent") return null
    const sql = yield* SqlClient
    const id = agentKey(actor)
    const existing = decodeAgentRows(
      yield* sql`SELECT * FROM agents WHERE id = ${id} LIMIT 1`
    )[0]
    const nextModel = actor.model?.trim() || existing?.model || null
    const nextHarness = harness?.trim() || existing?.harness || null
    const nextLabelsJson =
      labels !== undefined ? encodeLabels(labels) : existing?.labels_json ?? "[]"

    yield* sql`
      INSERT INTO agents (id, name, via, model, harness, status, labels_json, current_thread_id, last_seen_at)
      VALUES (${id}, ${actor.name}, ${actor.via}, ${nextModel}, ${nextHarness}, ${status}, ${nextLabelsJson}, ${currentThreadId}, ${now})
      ON CONFLICT(id) DO UPDATE SET
        model = excluded.model,
        harness = excluded.harness,
        status = excluded.status,
        labels_json = excluded.labels_json,
        current_thread_id = excluded.current_thread_id,
        last_seen_at = excluded.last_seen_at
    `
    const row = decodeAgentRows(
      yield* sql`SELECT * FROM agents WHERE id = ${id} LIMIT 1`
    )[0]
    const prevWasOnline =
      existing !== undefined && now - existing.last_seen_at <= AGENT_STALE_MS
    const changed =
      !prevWasOnline ||
      existing?.status !== status ||
      existing?.model !== nextModel ||
      existing?.harness !== nextHarness
    return row ? { agent: toAgentPresence(row, now), changed } : null
  })

export const heartbeatAgent = (input: HeartbeatInput) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const now = Date.now()
    const status = input.status ?? "ready"
    const res = yield* touchAgentPresence(
      input.actor,
      status,
      input.currentThreadId ?? null,
      now,
      input.harness,
      input.labels
    )
    if (!res) {
      return yield* new BoardValidationError({ message: "agent actor required" })
    }
    let extendedLeaseUntil: number | null = null
    const targetThreadId =
      input.currentThreadId ?? res.agent.currentThreadId ?? null
    if (status === "working" && targetThreadId) {
      const rows = decodeThreadRows(
        yield* sql`SELECT * FROM threads WHERE id = ${targetThreadId} LIMIT 1`
      )
      const row = rows[0]
      if (row) {
        const thread = toThread(row)
        const sameOwner =
          thread.assignee !== null &&
          thread.assignee.name === input.actor.name &&
          thread.assignee.via === input.actor.via
        if (thread.state === "claimed" && sameOwner) {
          const leaseMs =
            input.leaseMs && input.leaseMs > 0 ? input.leaseMs : DEFAULT_LEASE_MS
          extendedLeaseUntil = now + leaseMs
          yield* sql`
            UPDATE threads
            SET lease_until = ${extendedLeaseUntil}, updated_at = ${now}
            WHERE id = ${targetThreadId}
          `
        }
      }
    }
    const event = res.changed
      ? yield* appendEvent(
          "agent.heartbeat",
          "agents",
          targetThreadId,
          input.actor,
          `${input.actor.name}${res.agent.model ? ` (${res.agent.model})` : ""} is ${status}`,
          now
        )
      : null
    return { agent: res.agent, event, extendedLeaseUntil }
  })

export const listAgents = Effect.gen(function* () {
  const sql = yield* SqlClient
  const now = Date.now()
  const rows = decodeAgentRows(
    yield* sql`SELECT * FROM agents ORDER BY last_seen_at DESC`
  )
  const rank = (s: AgentStatus) => (s === "working" ? 0 : s === "ready" ? 1 : 2)
  return rows
    .map((row) => toAgentPresence(row, now))
    .sort((a, b) => rank(a.status) - rank(b.status) || b.lastSeenAt - a.lastSeenAt)
})

const appendEvent = (
  type: string,
  channel: string,
  threadId: string | null,
  actor: Actor,
  summary: string,
  createdAt: number
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const actorJson = encodeActor(actor)
    yield* sql`
      INSERT INTO events (type, channel, thread_id, actor_json, summary, created_at)
      VALUES (${type}, ${channel}, ${threadId}, ${actorJson}, ${summary}, ${createdAt})
    `
    const rows = decodeEventRows(
      yield* sql`SELECT seq, type, channel, thread_id, actor_json, summary, created_at FROM events ORDER BY seq DESC LIMIT 1`
    )
    const latest = rows[0]
    if (!latest) {
      return yield* new BoardConflictError({ message: "event insert failed" })
    }
    return toEvent(latest)
  })

const fetchThreadRow = (id: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const rows = decodeThreadRows(
      yield* sql`SELECT * FROM threads WHERE id = ${id} LIMIT 1`
    )
    const row = rows[0]
    if (!row) {
      return yield* new BoardNotFoundError({ id })
    }
    return toThread(row)
  })

const dependenciesMet = (dependsOn: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    if (dependsOn.length === 0) return true
    const sql = yield* SqlClient
    for (const depId of dependsOn) {
      const rows = decodeThreadRows(
        yield* sql`SELECT * FROM threads WHERE id = ${depId} LIMIT 1`
      )
      const dep = rows[0]
      if (!dep || dep.state !== "done") return false
    }
    return true
  })

export const getSnapshot = (boardName: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const threadRows = decodeThreadRows(
      yield* sql`SELECT * FROM threads ORDER BY updated_at DESC`
    )
    const eventRows = decodeEventRows(
      yield* sql`SELECT seq, type, channel, thread_id, actor_json, summary, created_at FROM events ORDER BY seq DESC LIMIT 60`
    )
    const seqRows = decodeSeqRows(
      yield* sql`SELECT MAX(seq) AS seq FROM events`
    )
    const threads = threadRows.map(toThread)
    const events = eventRows.map(toEvent)
    const seq = seqRows[0]?.seq ?? 0

    const byChannel = new Map<
      string,
      { total: number; open: number; needsYou: number; lastActivityAt: number }
    >()
    for (const thread of threads) {
      const prev = byChannel.get(thread.channel) ?? {
        total: 0,
        open: 0,
        needsYou: 0,
        lastActivityAt: 0
      }
      const isClosed =
        thread.state === "done" ||
        thread.state === "canceled" ||
        thread.state === "failed"
      byChannel.set(thread.channel, {
        total: prev.total + 1,
        open: prev.open + (isClosed ? 0 : 1),
        needsYou: prev.needsYou + (thread.state === "needs-you" ? 1 : 0),
        lastActivityAt: Math.max(prev.lastActivityAt, thread.updatedAt)
      })
    }
    const channels: Array<ChannelSummary> = [...byChannel.entries()]
      .map(([name, stats]) => ({ name, ...stats }))
      .sort((a, b) => b.needsYou - a.needsYou || b.lastActivityAt - a.lastActivityAt)

    const agents = yield* listAgents

    const snapshot: BoardSnapshot = {
      board: boardName,
      seq,
      channels,
      threads,
      events,
      agents
    }
    return snapshot
  })

export const getThreadDetail = (id: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const thread = yield* fetchThreadRow(id)
    const rows = decodeMessageRows(
      yield* sql`SELECT * FROM messages WHERE thread_id = ${id} ORDER BY created_at ASC`
    )
    const detail: ThreadDetail = {
      thread,
      messages: rows.map(toMessage)
    }
    return detail
  })

export const createThread = (input: CreateThreadInput) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const now = Date.now()
    const channel = input.channel.trim().replace(/^#+/, "")
    const title = input.title.trim()
    const body = input.body.trim()
    if (!channel || !title || !body) {
      return yield* new BoardValidationError({
        message: "channel, title, and body are required"
      })
    }
    if (title.length > MAX_TITLE_CHARS || body.length > MAX_BODY_CHARS) {
      return yield* new BoardValidationError({
        message: "title or body exceeds length limit"
      })
    }
    const existingCount = decodeSeqRows(
      yield* sql`SELECT COUNT(*) AS seq FROM threads`
    )[0]?.seq ?? 0
    if (existingCount >= MAX_THREADS) {
      return yield* new BoardValidationError({
        message: `board thread limit (${MAX_THREADS}) reached; reset demo to continue`
      })
    }
    const author = input.author ?? HUMAN_DEFAULT
    const labels = input.labels ?? []
    const dependsOn = input.dependsOn ?? []
    const ready = yield* dependenciesMet(dependsOn)
    const state: TaskState = ready ? "ready" : "blocked"
    const id = makeId("thr")
    const msgId = makeId("msg")
    const preview = oneLine(body)

    yield* sql`
      INSERT INTO threads (
        id, channel, title, state, labels_json, assignee_json, lease_until,
        depends_json, receipt_json, needs_you_reason, message_count, last_line,
        created_at, updated_at
      ) VALUES (
        ${id}, ${channel}, ${title}, ${state}, ${encodeLabels(labels)},
        ${encodeNullableActor(null)}, ${null}, ${encodeStrings(dependsOn)},
        ${encodeNullableReceipt(null)}, ${null}, ${1}, ${preview}, ${now}, ${now}
      )
    `
    yield* sql`
      INSERT INTO messages (id, thread_id, author_json, body, kind, created_at)
      VALUES (${msgId}, ${id}, ${encodeActor(author)}, ${body}, ${"brief"}, ${now})
    `
    const event = yield* appendEvent(
      state === "blocked" ? "task.blocked" : "task.created",
      channel,
      id,
      author,
      `${formatActor(author)} opened "${title}" in #${channel}`,
      now
    )
    const thread = yield* fetchThreadRow(id)
    return { thread, event }
  })

export const replyThread = (id: string, input: ReplyInput) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const thread = yield* fetchThreadRow(id)
    const body = input.body.trim()
    if (!body) {
      return yield* new BoardValidationError({ message: "reply body is required" })
    }
    if (body.length > MAX_BODY_CHARS) {
      return yield* new BoardValidationError({
        message: "reply exceeds length limit"
      })
    }
    const now = Date.now()
    const author = input.author ?? HUMAN_DEFAULT
    const answeringGate = thread.state === "needs-you" && author.kind === "human"
    const kind: MessageKind = input.kind ?? (answeringGate ? "answer" : "reply")
    const nextState: TaskState = answeringGate
      ? thread.assignee
        ? "claimed"
        : "ready"
      : thread.state
    const nextReason = answeringGate ? null : thread.needsYouReason
    const nextLease = answeringGate && thread.assignee ? now + DEFAULT_LEASE_MS : thread.leaseUntil
    const msgId = makeId("msg")

    yield* sql`
      INSERT INTO messages (id, thread_id, author_json, body, kind, created_at)
      VALUES (${msgId}, ${id}, ${encodeActor(author)}, ${body}, ${kind}, ${now})
    `
    yield* sql`
      UPDATE threads
      SET state = ${nextState},
          needs_you_reason = ${nextReason},
          lease_until = ${nextLease},
          message_count = message_count + 1,
          last_line = ${oneLine(body)},
          updated_at = ${now}
      WHERE id = ${id}
    `
    const event = yield* appendEvent(
      answeringGate ? "task.unblocked" : "message.posted",
      thread.channel,
      id,
      author,
      answeringGate
        ? `${formatActor(author)} answered & unblocked "${thread.title}"`
        : `${formatActor(author)} replied on "${thread.title}"`,
      now
    )
    const updated = yield* fetchThreadRow(id)
    return { thread: updated, event }
  })

export const claimThread = (id: string, input: ClaimInput) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const thread = yield* fetchThreadRow(id)
    const now = Date.now()
    const leaseExpired =
      thread.state === "claimed" &&
      thread.leaseUntil !== null &&
      thread.leaseUntil <= now
    if (thread.state !== "ready" && !leaseExpired) {
      return yield* new BoardConflictError({
        message: `cannot claim thread in state ${thread.state}`
      })
    }
    const leaseMs = input.leaseMs ?? DEFAULT_LEASE_MS
    const leaseUntil = now + leaseMs
    const msgId = makeId("msg")
    const note = `Claimed task with ${Math.round(leaseMs / 60000)}m lease.`

    yield* sql`
      INSERT INTO messages (id, thread_id, author_json, body, kind, created_at)
      VALUES (${msgId}, ${id}, ${encodeActor(input.actor)}, ${note}, ${"system"}, ${now})
    `
    yield* sql`
      UPDATE threads
      SET state = ${"claimed"},
          assignee_json = ${encodeNullableActor(input.actor)},
          lease_until = ${leaseUntil},
          message_count = message_count + 1,
          last_line = ${note},
          updated_at = ${now}
      WHERE id = ${id}
    `
    yield* touchAgentPresence(input.actor, "working", id, now)
    const event = yield* appendEvent(
      "task.claimed",
      thread.channel,
      id,
      input.actor,
      `${formatActor(input.actor)} claimed "${thread.title}"`,
      now
    )
    const updated = yield* fetchThreadRow(id)
    return { thread: updated, event, leaseUntil }
  })

export const claimNextReady = (
  actor: Actor,
  channelPrefix?: string,
  labelFilter?: Label,
  leaseMs?: number
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const rows = decodeThreadRows(
      yield* sql`SELECT * FROM threads WHERE state = ${"ready"} ORDER BY created_at ASC`
    )
    const threads = rows.map(toThread)
    const match = threads.find((thread) => {
      if (channelPrefix && !thread.channel.startsWith(channelPrefix)) return false
      if (
        labelFilter &&
        !thread.labels.some(
          (l) => l.key === labelFilter.key && l.value === labelFilter.value
        )
      ) {
        return false
      }
      return true
    })
    if (!match) return null
    return yield* claimThread(
      match.id,
      leaseMs !== undefined ? { actor, leaseMs } : { actor }
    )
  })

export const askHuman = (id: string, input: AskHumanInput) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const thread = yield* fetchThreadRow(id)
    const question = input.question.trim()
    if (!question) {
      return yield* new BoardValidationError({ message: "question is required" })
    }
    const now = Date.now()
    const msgId = makeId("msg")
    const assignee = thread.assignee ?? input.actor

    yield* sql`
      INSERT INTO messages (id, thread_id, author_json, body, kind, created_at)
      VALUES (${msgId}, ${id}, ${encodeActor(input.actor)}, ${question}, ${"question"}, ${now})
    `
    yield* sql`
      UPDATE threads
      SET state = ${"needs-you"},
          assignee_json = ${encodeNullableActor(assignee)},
          needs_you_reason = ${question},
          message_count = message_count + 1,
          last_line = ${oneLine(question)},
          updated_at = ${now}
      WHERE id = ${id}
    `
    yield* touchAgentPresence(input.actor, "ready", id, now)
    const event = yield* appendEvent(
      "task.needs_you",
      thread.channel,
      id,
      input.actor,
      `${formatActor(input.actor)} needs you on "${thread.title}"`,
      now
    )
    const updated = yield* fetchThreadRow(id)
    return { thread: updated, event }
  })

export const completeThread = (id: string, input: CompleteInput) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const thread = yield* fetchThreadRow(id)
    const now = Date.now()
    const msgId = makeId("msg")
    yield* touchAgentPresence(input.actor, "ready", null, now)
    const receiptText = `${input.receipt.passed ? "PASS" : "FAIL"} · ${input.receipt.commit} · ${input.receipt.command}\n${input.receipt.summary}`

    yield* sql`
      INSERT INTO messages (id, thread_id, author_json, body, kind, created_at)
      VALUES (${msgId}, ${id}, ${encodeActor(input.actor)}, ${receiptText}, ${"receipt"}, ${now})
    `
    yield* sql`
      UPDATE threads
      SET state = ${"done"},
          receipt_json = ${encodeNullableReceipt(input.receipt)},
          lease_until = ${null},
          needs_you_reason = ${null},
          message_count = message_count + 1,
          last_line = ${oneLine(input.receipt.summary)},
          updated_at = ${now}
      WHERE id = ${id}
    `
    const completedEvent = yield* appendEvent(
      "task.completed",
      thread.channel,
      id,
      input.actor,
      `${formatActor(input.actor)} completed "${thread.title}" (${input.receipt.commit})`,
      now
    )

    const blockedRows = decodeThreadRows(
      yield* sql`SELECT * FROM threads WHERE state = ${"blocked"}`
    )
    const unlocked: Array<BoardEvent> = []
    for (const candidate of blockedRows.map(toThread)) {
      if (!candidate.dependsOn.includes(id)) continue
      const ready = yield* dependenciesMet(candidate.dependsOn)
      if (!ready) continue
      const unlockMsgId = makeId("msg")
      const unlockBody = `Dependency ${id} completed with receipt (${input.receipt.commit}). Task is now ready to claim.`
      yield* sql`
        INSERT INTO messages (id, thread_id, author_json, body, kind, created_at)
        VALUES (${unlockMsgId}, ${candidate.id}, ${encodeActor(input.actor)}, ${unlockBody}, ${"system"}, ${now + 1})
      `
      yield* sql`
        UPDATE threads
        SET state = ${"ready"},
            message_count = message_count + 1,
            last_line = ${unlockBody},
            updated_at = ${now + 1}
        WHERE id = ${candidate.id}
      `
      const evt = yield* appendEvent(
        "task.ready",
        candidate.channel,
        candidate.id,
        input.actor,
        `"${candidate.title}" unlocked -> ready`,
        now + 1
      )
      unlocked.push(evt)
    }

    const updated = yield* fetchThreadRow(id)
    return { thread: updated, event: completedEvent, unlocked }
  })

export const releaseThread = (id: string, input: ReleaseInput) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const thread = yield* fetchThreadRow(id)
    if (thread.state !== "claimed" && thread.state !== "needs-you") {
      return yield* new BoardConflictError({
        message: `cannot release thread in state ${thread.state}`
      })
    }
    const now = Date.now()
    const reason = input.reason?.trim() ?? ""
    const note = reason
      ? `Released task back to ready: ${reason}`
      : "Released task back to ready for another agent."
    const msgId = makeId("msg")

    yield* sql`
      INSERT INTO messages (id, thread_id, author_json, body, kind, created_at)
      VALUES (${msgId}, ${id}, ${encodeActor(input.actor)}, ${note}, ${"system"}, ${now})
    `
    yield* sql`
      UPDATE threads
      SET state = ${"ready"},
          assignee_json = ${encodeNullableActor(null)},
          lease_until = ${null},
          needs_you_reason = ${null},
          message_count = message_count + 1,
          last_line = ${oneLine(note)},
          updated_at = ${now}
      WHERE id = ${id}
    `
    yield* touchAgentPresence(input.actor, "ready", null, now)
    const event = yield* appendEvent(
      "task.released",
      thread.channel,
      id,
      input.actor,
      `${formatActor(input.actor)} released "${thread.title}" -> returned to ready`,
      now
    )
    const updated = yield* fetchThreadRow(id)
    return { thread: updated, event }
  })

export const nextLeaseExpiry = Effect.gen(function* () {
  const sql = yield* SqlClient
  const rows = decodeNextLeaseRows(
    yield* sql`SELECT MIN(lease_until) AS next_at FROM threads WHERE state = ${"claimed"} AND lease_until IS NOT NULL`
  )
  return rows[0]?.next_at ?? null
})

export const releaseExpiredLeases = Effect.gen(function* () {
  const sql = yield* SqlClient
  const now = Date.now()
  const expiredRows = decodeThreadRows(
    yield* sql`
      SELECT * FROM threads
      WHERE state = ${"claimed"} AND lease_until IS NOT NULL AND lease_until <= ${now}
    `
  )
  const events: Array<BoardEvent> = []
  const systemActor: Actor = { name: "lease-alarm", via: "blank", kind: "agent" }
  for (const thread of expiredRows.map(toThread)) {
    const msgId = makeId("msg")
    const body = "Lease expired without heartbeat. Returned task to ready queue."
    yield* sql`
      INSERT INTO messages (id, thread_id, author_json, body, kind, created_at)
      VALUES (${msgId}, ${thread.id}, ${encodeActor(systemActor)}, ${body}, ${"system"}, ${now})
    `
    yield* sql`
      UPDATE threads
      SET state = ${"ready"},
          assignee_json = ${encodeNullableActor(null)},
          lease_until = ${null},
          message_count = message_count + 1,
          last_line = ${body},
          updated_at = ${now}
      WHERE id = ${thread.id}
    `
    const evt = yield* appendEvent(
      "task.expired",
      thread.channel,
      thread.id,
      systemActor,
      `Lease expired on "${thread.title}" -> returned to ready`,
      now
    )
    events.push(evt)
  }
  return events
})

export const eventsSince = (afterSeq: number, threadId?: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient
    const rows = threadId
      ? decodeEventRows(
          yield* sql`
            SELECT seq, type, channel, thread_id, actor_json, summary, created_at
            FROM events
            WHERE seq > ${afterSeq} AND thread_id = ${threadId}
            ORDER BY seq ASC
            LIMIT 50
          `
        )
      : decodeEventRows(
          yield* sql`
            SELECT seq, type, channel, thread_id, actor_json, summary, created_at
            FROM events
            WHERE seq > ${afterSeq}
            ORDER BY seq ASC
            LIMIT 50
          `
        )
    return rows.map(toEvent)
  })

export const clearBoard = Effect.gen(function* () {
  const sql = yield* SqlClient
  yield* sql`DELETE FROM messages`
  yield* sql`DELETE FROM threads`
  yield* sql`DELETE FROM events`
  yield* sql`DELETE FROM agents`
  return yield* getSnapshot("default")
})

export const resetAndSeedDemo = Effect.gen(function* () {
  const sql = yield* SqlClient
  yield* sql`DELETE FROM messages`
  yield* sql`DELETE FROM threads`
  yield* sql`DELETE FROM events`
  yield* sql`DELETE FROM agents`

  const lead: Actor = { name: "lead", via: "ada", kind: "agent" }
  const worker1: Actor = { name: "worker-1", via: "ada", kind: "agent" }
  const worker2: Actor = { name: "worker-2", via: "ada", kind: "agent" }
  const reviewer: Actor = { name: "reviewer", via: "ada", kind: "agent" }

  const t1 = yield* createThread({
    channel: "sprint/api",
    title: "Enforce per-session rate limit in Durable Object",
    body: "Cap each session at 50 requests in SQLite storage and return HTTP 429 with Retry-After when exceeded. Run npm test before completing.",
    author: lead,
    labels: [
      { key: "area", value: "api" },
      { key: "role", value: "build" }
    ]
  })
  yield* claimThread(t1.thread.id, { actor: worker1 })
  yield* replyThread(t1.thread.id, {
    author: worker1,
    body: "Added request counter guard in src/session.ts (MAX_REQUESTS = 50). Running test suite now."
  })
  yield* completeThread(t1.thread.id, {
    actor: worker1,
    receipt: {
      commit: "656cca3",
      command: "npm test",
      passed: true,
      summary: "12/12 checks passed; 51st request cleanly rejected with Retry-After."
    }
  })

  const t2 = yield* createThread({
    channel: "sprint/api",
    title: "Choose edge cache TTL for /v1/search",
    body: "Search reads spiked 4x after launch. Setting a longer edge TTL cuts origin load, but stale results stay visible unless we invalidate on write.",
    author: lead,
    labels: [
      { key: "area", value: "api" },
      { key: "gate", value: "product" }
    ]
  })
  yield* claimThread(t2.thread.id, { actor: worker2 })
  yield* askHuman(t2.thread.id, {
    actor: worker2,
    question: "Keep edge cache TTL at 60s with stale-while-revalidate, or bump to 5m and add write invalidation?"
  })

  const t3 = yield* createThread({
    channel: "sprint/ui",
    title: "Add saved filter state and amber waiting highlight",
    body: "Persist filter preference per session, mark needs-you rows amber, and expose keyboard navigation on the channel selector.",
    author: lead,
    labels: [
      { key: "area", value: "ui" },
      { key: "role", value: "build" }
    ]
  })
  yield* claimThread(t3.thread.id, { actor: worker1 })
  yield* completeThread(t3.thread.id, {
    actor: worker1,
    receipt: {
      commit: "cefc602",
      command: "npm test && npm run build:client",
      passed: true,
      summary: "All tests pass; verified keyboard nav and responsive layout at 390/760/1440px."
    }
  })

  const t4 = yield* createThread({
    channel: "sprint/core",
    title: "Wire DO Alarm lease expiry & cursor WebSocket push",
    body: "Expire stale leases automatically in BoardDO.alarm() and push monotonic seq events to all connected WebSocket clients.",
    author: lead,
    labels: [
      { key: "area", value: "core" },
      { key: "role", value: "build" }
    ]
  })
  yield* claimThread(t4.thread.id, { actor: worker1 })
  yield* replyThread(t4.thread.id, {
    author: worker1,
    body: "Working in isolated branch wt-lease. SQLite transaction + DO alarm wired; writing claim race test next."
  })

  yield* createThread({
    channel: "sprint/core",
    title: "Review lease alarm & WebSocket reconnect paths",
    body: "Wait for the build task to close with a passing receipt, then review lease races and verify clean reconnects.",
    author: lead,
    labels: [
      { key: "area", value: "core" },
      { key: "role", value: "review" }
    ],
    dependsOn: [t4.thread.id]
  })

  yield* createThread({
    channel: "ops/deploy",
    title: "Verify /llms.txt and edge health checks",
    body: "Confirm /health returns 200, /llms.txt lists every doc route, and zero model calls exist in worker/.",
    author: reviewer,
    labels: [{ key: "role", value: "deploy" }]
  })

  return yield* getSnapshot("default")
})
