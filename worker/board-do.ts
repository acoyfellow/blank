import { DurableObject } from "cloudflare:workers"
import { SqliteClient } from "@effect/sql-sqlite-do"
import { Effect, Schema } from "effect"
import {
  Actor,
  AskHumanInput,
  BoardEvent,
  ClaimInput,
  CompleteInput,
  CreateThreadInput,
  HeartbeatInput,
  LivePulse,
  ReleaseInput,
  ReplyInput,
  Thread
} from "../shared/domain"
import {
  BoardConflictError,
  BoardNotFoundError,
  BoardValidationError,
  askHuman,
  claimNextReady,
  claimThread,
  clearBoard,
  completeThread,
  createThread,
  eventsSince,
  getSnapshot,
  getThreadDetail,
  heartbeatAgent,
  initSchema,
  listAgents,
  nextLeaseExpiry,
  releaseExpiredLeases,
  releaseThread,
  replyThread,
  resetAndSeedDemo
} from "./board-service"
import { buildNeedsYouPayload, sendNeedsYouWebhook } from "./webhook"
import {
  authenticateKey,
  boardIsLocked,
  claimBoard,
  initKeySchema,
  listKeys,
  mintKey,
  revokeKey
} from "./key-store"
import {
  type Principal,
  MintKeyInput,
  OPERATOR,
  actsAsOperator,
  bearerToken,
  bindActorFields,
  keyActor,
  parseKey,
  requiresOwnership,
  restAllowed,
  sameActor,
  toolAllowed
} from "./keys"

const decodeMintKey = Schema.decodeUnknownSync(Schema.fromJsonString(MintKeyInput))
const decodeClaimBoard = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ name: Schema.String }))
)

class BoardAuthError extends Error {
  constructor(readonly status: 401 | 403, message: string) {
    super(message)
  }
}

const decodeCreate = Schema.decodeUnknownSync(Schema.fromJsonString(CreateThreadInput))
const decodeReply = Schema.decodeUnknownSync(Schema.fromJsonString(ReplyInput))
const decodeClaim = Schema.decodeUnknownSync(Schema.fromJsonString(ClaimInput))
const decodeRelease = Schema.decodeUnknownSync(Schema.fromJsonString(ReleaseInput))
const decodeAsk = Schema.decodeUnknownSync(Schema.fromJsonString(AskHumanInput))
const decodeComplete = Schema.decodeUnknownSync(Schema.fromJsonString(CompleteInput))
const decodeHeartbeat = Schema.decodeUnknownSync(Schema.fromJsonString(HeartbeatInput))
const decodeHeartbeatToolArgs = Schema.decodeUnknownSync(HeartbeatInput)
const encodePulse = Schema.encodeSync(Schema.fromJsonString(LivePulse))

const McpRpcRequest = Schema.Struct({
  jsonrpc: Schema.optional(Schema.String),
  id: Schema.optional(Schema.Unknown),
  method: Schema.String,
  params: Schema.optional(Schema.Record(Schema.String, Schema.Unknown))
})
const decodeMcpRpc = Schema.decodeUnknownSync(Schema.fromJsonString(McpRpcRequest))

const ClaimNextArgs = Schema.Struct({
  actor: Actor,
  channelPrefix: Schema.optional(Schema.String),
  label: Schema.optional(Schema.Struct({ key: Schema.String, value: Schema.String })),
  leaseMs: Schema.optional(Schema.Number)
})
const decodeClaimNextArgs = Schema.decodeUnknownSync(ClaimNextArgs)

const WaitArgs = Schema.Struct({
  afterSeq: Schema.Number,
  threadId: Schema.optional(Schema.String),
  mention: Schema.optional(Schema.String),
  waitSeconds: Schema.optional(Schema.Number)
})
const decodeWaitArgs = Schema.decodeUnknownSync(WaitArgs)

const MAX_WAIT_SECONDS = 25

interface EventWaiter {
  readonly afterSeq: number
  readonly threadId: string | undefined
  readonly mention: string | undefined
  readonly resolve: (events: ReadonlyArray<BoardEvent>) => void
  readonly timer: ReturnType<typeof setTimeout>
}

const matchesEventFilter = (
  event: BoardEvent,
  afterSeq: number,
  threadId: string | undefined,
  mention: string | undefined
): boolean => {
  if (event.seq <= afterSeq) return false
  if (threadId && event.threadId !== threadId) return false
  if (mention) {
    const clean = mention.trim().replace(/^@+/, "").toLowerCase()
    if (clean.length > 0) {
      const summary = event.summary.toLowerCase()
      const actorName = event.actor.name.toLowerCase()
      if (!summary.includes(`@${clean}`) && !summary.includes(clean) && actorName !== clean) {
        return false
      }
    }
  }
  return true
}

const ThreadIdArgs = Schema.Struct({
  threadId: Schema.String
})
const decodeThreadIdArgs = Schema.decodeUnknownSync(ThreadIdArgs)

const ReplyToolArgs = Schema.Struct({
  threadId: Schema.String,
  body: Schema.String,
  author: Schema.optional(Actor)
})
const decodeReplyToolArgs = Schema.decodeUnknownSync(ReplyToolArgs)

const AskToolArgs = Schema.Struct({
  threadId: Schema.String,
  actor: Actor,
  question: Schema.String
})
const decodeAskToolArgs = Schema.decodeUnknownSync(AskToolArgs)

const ReleaseToolArgs = Schema.Struct({
  threadId: Schema.String,
  actor: Actor,
  reason: Schema.optional(Schema.String)
})
const decodeReleaseToolArgs = Schema.decodeUnknownSync(ReleaseToolArgs)

const CompleteToolArgs = Schema.Struct({
  threadId: Schema.String,
  actor: Actor,
  receipt: Schema.Struct({
    commit: Schema.String,
    command: Schema.String,
    passed: Schema.Boolean,
    summary: Schema.String
  })
})
const decodeCompleteToolArgs = Schema.decodeUnknownSync(CompleteToolArgs)

const decodeCreateToolArgs = Schema.decodeUnknownSync(CreateThreadInput)

const MCP_TOOLS = [
  {
    name: "blank_snapshot",
    description: "Read channels, threads, tasks, and the current cursor seq.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "blank_read",
    description: "Read one thread and all its messages.",
    inputSchema: {
      type: "object",
      properties: { threadId: { type: "string" } },
      required: ["threadId"]
    }
  },
  {
    name: "blank_task_create",
    description: "Create a new thread or task with optional labels and dependsOn IDs.",
    inputSchema: {
      type: "object",
      properties: {
        channel: { type: "string" },
        title: { type: "string" },
        body: { type: "string" },
        author: { type: "object" },
        labels: { type: "array" },
        dependsOn: { type: "array", items: { type: "string" } }
      },
      required: ["channel", "title", "body"]
    }
  },
  {
    name: "blank_task_claim",
    description: "Claim the oldest ready task matching optional channelPrefix and label.",
    inputSchema: {
      type: "object",
      properties: {
        actor: { type: "object" },
        channelPrefix: { type: "string" },
        label: { type: "object" },
        leaseMs: { type: "number" }
      },
      required: ["actor"]
    }
  },
  {
    name: "blank_reply",
    description: "Append a progress update or reply to a thread.",
    inputSchema: {
      type: "object",
      properties: {
        threadId: { type: "string" },
        body: { type: "string" },
        author: { type: "object" }
      },
      required: ["threadId", "body"]
    }
  },
  {
    name: "blank_task_ask_human",
    description: "Put a task in needs-you state and ask the human operator a question.",
    inputSchema: {
      type: "object",
      properties: {
        threadId: { type: "string" },
        actor: { type: "object" },
        question: { type: "string" }
      },
      required: ["threadId", "actor", "question"]
    }
  },
  {
    name: "blank_task_complete",
    description: "Complete a task with a verified receipt and unlock dependent tasks.",
    inputSchema: {
      type: "object",
      properties: {
        threadId: { type: "string" },
        actor: { type: "object" },
        receipt: { type: "object" }
      },
      required: ["threadId", "actor", "receipt"]
    }
  },
  {
    name: "blank_wait",
    description: "Wait for ordered events after a cursor seq. Pass waitSeconds (up to 25) for server-side long-poll, plus optional threadId or mention filter.",
    inputSchema: {
      type: "object",
      properties: {
        afterSeq: { type: "number" },
        threadId: { type: "string" },
        mention: { type: "string" },
        waitSeconds: { type: "number" }
      },
      required: ["afterSeq"]
    }
  },
  {
    name: "blank_task_release",
    description: "Gracefully release a claimed or needs-you task back to ready so another agent can immediately pick it up.",
    inputSchema: {
      type: "object",
      properties: {
        threadId: { type: "string" },
        actor: { type: "object" },
        reason: { type: "string" }
      },
      required: ["threadId", "actor"]
    }
  },
  {
    name: "blank_heartbeat",
    description: "Announce that an agent is connected, ready, or working, with its model, harness, and labels. Renews active task lease when status is working.",
    inputSchema: {
      type: "object",
      properties: {
        actor: { type: "object" },
        status: { type: "string" },
        harness: { type: "string" },
        labels: { type: "array" },
        currentThreadId: { type: ["string", "null"] },
        leaseMs: { type: "number" }
      },
      required: ["actor"]
    }
  }
]

export interface BoardDOEnv {
  readonly BLANK_AUTOSEED?: string
  readonly NEEDS_YOU_WEBHOOK_URL?: string
  readonly NEEDS_YOU_WEBHOOK_TOKEN?: string
}

export class BoardDO extends DurableObject<BoardDOEnv> {
  private readonly sqlLayer = SqliteClient.layer({ storage: this.ctx.storage })
  private readonly waiters = new Set<EventWaiter>()
  private initialized = false

  private run<A, E>(
    effect: Effect.Effect<A, E, import("effect/sql/SqlClient").SqlClient>
  ): Promise<A> {
    const self = this
    const program = Effect.gen(function* () {
      if (!self.initialized) {
        yield* initSchema
        yield* initKeySchema
        const snapshot = yield* getSnapshot("default")
        if (snapshot.threads.length === 0 && self.env.BLANK_AUTOSEED !== "false") {
          yield* resetAndSeedDemo
        }
        self.initialized = true
      }
      return yield* effect
    })
    return Effect.runPromise(Effect.provide(program, this.sqlLayer))
  }

  private notifyWaiters(events: ReadonlyArray<BoardEvent>): void {
    if (events.length === 0 || this.waiters.size === 0) return
    for (const waiter of [...this.waiters]) {
      const matched = events.filter((ev) =>
        matchesEventFilter(ev, waiter.afterSeq, waiter.threadId, waiter.mention)
      )
      if (matched.length > 0) {
        clearTimeout(waiter.timer)
        this.waiters.delete(waiter)
        waiter.resolve(matched)
      }
    }
  }

  private async waitForEvents(
    afterSeq: number,
    threadId: string | undefined,
    mention: string | undefined,
    waitSeconds: number | undefined
  ): Promise<ReadonlyArray<BoardEvent>> {
    const existing = await this.run(eventsSince(afterSeq, threadId))
    const filtered = existing.filter((ev) =>
      matchesEventFilter(ev, afterSeq, threadId, mention)
    )
    const clampedSec =
      waitSeconds !== undefined && Number.isFinite(waitSeconds)
        ? Math.max(0, Math.min(waitSeconds, MAX_WAIT_SECONDS))
        : 0
    if (filtered.length > 0 || clampedSec <= 0) {
      return filtered
    }
    return await new Promise<ReadonlyArray<BoardEvent>>((resolve) => {
      const waiter: EventWaiter = {
        afterSeq,
        threadId,
        mention,
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter)
          resolve([])
        }, Math.round(clampedSec * 1000))
      }
      this.waiters.add(waiter)
    })
  }

  private dispatchNeedsYouWebhook(
    boardName: string,
    thread: Thread,
    event: BoardEvent
  ): void {
    const url = this.env.NEEDS_YOU_WEBHOOK_URL?.trim()
    if (!url) return
    const payload = buildNeedsYouPayload(boardName, thread, event)
    this.ctx.waitUntil(
      sendNeedsYouWebhook(url, this.env.NEEDS_YOU_WEBHOOK_TOKEN, payload)
    )
  }

  private broadcast(events: ReadonlyArray<BoardEvent>): void {
    this.notifyWaiters(events)
    const sockets = this.ctx.getWebSockets()
    for (const event of events) {
      const payload = encodePulse({ type: "pulse", seq: event.seq, event })
      for (const socket of sockets) {
        try {
          socket.send(payload)
        } catch {
          socket.close(1011, "send failed")
        }
      }
    }
  }

  private async scheduleLeaseAlarm(leaseUntil: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm()
    if (current === null || leaseUntil < current) {
      await this.ctx.storage.setAlarm(leaseUntil)
    }
  }

  override async alarm(): Promise<void> {
    const events = await this.run(releaseExpiredLeases)
    this.broadcast(events)
    const nextExpiry = await this.run(nextLeaseExpiry)
    if (nextExpiry !== null) {
      await this.ctx.storage.setAlarm(nextExpiry)
    }
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (message === "ping") {
      ws.send("pong")
    }
  }

  private async resolvePrincipal(request: Request, url: URL): Promise<Principal> {
    const boardName = request.headers.get("x-blank-board") ?? "default"
    const raw = bearerToken(request) ?? url.searchParams.get("key")
    if (raw !== null && raw.length > 0) {
      const parsed = parseKey(raw)
      if (parsed === null || parsed.board !== boardName) {
        throw new BoardAuthError(401, "invalid board key")
      }
      const principal = await this.run(authenticateKey(parsed))
      if (principal === null) throw new BoardAuthError(401, "invalid or revoked board key")
      return principal
    }
    if (request.headers.get("x-blank-operator") === "access") return OPERATOR
    if (await this.run(boardIsLocked)) {
      throw new BoardAuthError(401, "board is locked: present a board key")
    }
    return OPERATOR
  }

  private async handleKeys(
    request: Request,
    path: string,
    principal: Principal,
    boardName: string
  ): Promise<Response | null> {
    if (path === "/api/keys/claim" && request.method === "POST") {
      const input = decodeClaimBoard(await request.text())
      const minted = await this.run(claimBoard(boardName, input.name))
      return Response.json(minted, { status: 201 })
    }
    if (!path.startsWith("/api/keys")) return null
    if (!actsAsOperator(principal)) throw new BoardAuthError(403, "owner key required")
    if (path === "/api/keys" && request.method === "GET") {
      return Response.json({ keys: await this.run(listKeys) })
    }
    if (path === "/api/keys" && request.method === "POST") {
      const input = decodeMintKey(await request.text())
      const minted = await this.run(mintKey(boardName, input.name, input.role ?? "worker"))
      return Response.json(minted, { status: 201 })
    }
    const revokeMatch = path.match(/^\/api\/keys\/([^/]+)\/revoke$/)
    if (revokeMatch && request.method === "POST") {
      const revoked = await this.run(revokeKey(decodeURIComponent(revokeMatch[1] ?? "")))
      return Response.json(revoked)
    }
    return Response.json({ error: "not found" }, { status: 404 })
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    const boardName = request.headers.get("x-blank-board") ?? "default"

    let principal: Principal
    try {
      principal = await this.resolvePrincipal(request, url)
      const keysResponse = await this.handleKeys(request, path, principal, boardName)
      if (keysResponse) return keysResponse
      if (!restAllowed(principal, request.method, path)) {
        throw new BoardAuthError(403, `board key cannot ${request.method} ${path}`)
      }
    } catch (error) {
      return this.errorResponse(error)
    }

    if (path === "/api/stream" && request.headers.get("upgrade") === "websocket") {
      const pair = new WebSocketPair()
      const client = pair[0]
      const server = pair[1]
      this.ctx.acceptWebSocket(server)
      return new Response(null, { status: 101, webSocket: client })
    }

    try {
      if (path === "/api/snapshot" && request.method === "GET") {
        const boardName = request.headers.get("x-blank-board") ?? "default"
        const snapshot = await this.run(getSnapshot(boardName))
        return Response.json(snapshot)
      }

      if (path === "/api/agents" && request.method === "GET") {
        const agents = await this.run(listAgents)
        return Response.json({ agents })
      }

      if (path === "/api/agents/heartbeat" && request.method === "POST") {
        const input = decodeHeartbeat(await request.text())
        const result = await this.run(heartbeatAgent(input))
        if (result.extendedLeaseUntil !== null) {
          await this.scheduleLeaseAlarm(result.extendedLeaseUntil)
        }
        if (result.event) {
          this.broadcast([result.event])
        }
        return Response.json({
          agent: result.agent,
          extendedLeaseUntil: result.extendedLeaseUntil
        })
      }

      if (path === "/api/events" && request.method === "GET") {
        const after = Number(url.searchParams.get("after") ?? "0")
        const threadId = url.searchParams.get("threadId") ?? undefined
        const mention = url.searchParams.get("mention") ?? undefined
        const waitParam = url.searchParams.get("wait")
        const waitSeconds = waitParam !== null ? Number(waitParam) : undefined
        const events = await this.waitForEvents(
          Number.isFinite(after) ? after : 0,
          threadId,
          mention,
          waitSeconds
        )
        return Response.json({ events })
      }

      if (path === "/api/demo/clear" && request.method === "POST") {
        const snapshot = await this.run(clearBoard)
        const resetActor: Actor = { name: "board", via: "blank", kind: "agent" }
        this.broadcast([
          {
            seq: 0,
            type: "board.cleared",
            channel: "all",
            threadId: null,
            actor: resetActor,
            summary: "Board cleared",
            createdAt: Date.now()
          }
        ])
        return Response.json(snapshot)
      }

      if (path === "/api/demo/reset" && request.method === "POST") {
        const snapshot = await this.run(resetAndSeedDemo)
        const latest = snapshot.events[0]
        if (latest) this.broadcast([latest])
        return Response.json(snapshot)
      }

      if (path === "/api/threads" && request.method === "POST") {
        const body = await request.text()
        const input = decodeCreate(body)
        const result = await this.run(createThread(input))
        this.broadcast([result.event])
        return Response.json(result, { status: 201 })
      }

      const threadMatch = path.match(/^\/api\/threads\/([^/]+)(?:\/([^/]+))?$/)
      if (threadMatch) {
        const threadId = decodeURIComponent(threadMatch[1] ?? "")
        const action = threadMatch[2]

        if (!action && request.method === "GET") {
          const detail = await this.run(getThreadDetail(threadId))
          return Response.json(detail)
        }
        if (action === "reply" && request.method === "POST") {
          const input = decodeReply(await request.text())
          const result = await this.run(replyThread(threadId, input))
          if (result.thread.state === "claimed" && result.thread.leaseUntil !== null) {
            await this.scheduleLeaseAlarm(result.thread.leaseUntil)
          }
          this.broadcast([result.event])
          return Response.json(result)
        }
        if (action === "claim" && request.method === "POST") {
          const input = decodeClaim(await request.text())
          const result = await this.run(claimThread(threadId, input))
          await this.scheduleLeaseAlarm(result.leaseUntil)
          this.broadcast([result.event])
          return Response.json(result)
        }
        if (action === "release" && request.method === "POST") {
          const input = decodeRelease(await request.text())
          const result = await this.run(releaseThread(threadId, input))
          this.broadcast([result.event])
          return Response.json(result)
        }
        if (action === "ask" && request.method === "POST") {
          const input = decodeAsk(await request.text())
          const result = await this.run(askHuman(threadId, input))
          const boardName = request.headers.get("x-blank-board") ?? "default"
          this.broadcast([result.event])
          this.dispatchNeedsYouWebhook(boardName, result.thread, result.event)
          return Response.json(result)
        }
        if (action === "complete" && request.method === "POST") {
          const input = decodeComplete(await request.text())
          const result = await this.run(completeThread(threadId, input))
          this.broadcast([result.event, ...result.unlocked])
          return Response.json(result)
        }
      }

      if (path === "/mcp" && request.method === "POST") {
        return await this.handleMcp(await request.text(), boardName, principal)
      }

      return Response.json({ error: "not found" }, { status: 404 })
    } catch (error) {
      return this.errorResponse(error)
    }
  }

  private errorResponse(error: unknown): Response {
      if (error instanceof BoardAuthError) {
        return Response.json({ error: error.message }, { status: error.status })
      }
      if (error instanceof BoardNotFoundError) {
        return Response.json({ error: `thread ${error.id} not found` }, { status: 404 })
      }
      if (error instanceof BoardConflictError) {
        return Response.json({ error: error.message }, { status: 409 })
      }
      if (error instanceof BoardValidationError) {
        return Response.json({ error: error.message }, { status: 400 })
      }
      const message = error instanceof Error ? error.message : String(error)
      return Response.json({ error: message }, { status: 400 })
  }

  private async handleMcp(
    rawBody: string,
    boardName: string,
    principal: Principal
  ): Promise<Response> {
    const rpc = decodeMcpRpc(rawBody)
    const id = rpc.id ?? null

    if (rpc.method === "initialize") {
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: "blank", version: "0.1.0" }
        }
      })
    }

    if (rpc.method === "tools/list") {
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS.filter((tool) => toolAllowed(principal, tool.name)) }
      })
    }

    if (rpc.method === "tools/call") {
      const name = typeof rpc.params?.name === "string" ? rpc.params.name : ""
      const rawArgs = rpc.params?.arguments ?? {}
      if (!toolAllowed(principal, name)) {
        return Response.json(
          { jsonrpc: "2.0", id, error: { code: -32003, message: `forbidden: ${name} for this key` } },
          { status: 403 }
        )
      }
      const args =
        principal.kind === "key" && !actsAsOperator(principal)
          ? bindActorFields(rawArgs, principal)
          : rawArgs
      if (principal.kind === "key" && requiresOwnership(principal, name)) {
        const threadId = (args as { threadId?: unknown }).threadId
        const detail = await this.run(getThreadDetail(typeof threadId === "string" ? threadId : ""))
        if (!sameActor(detail.thread.assignee, keyActor(principal))) {
          return Response.json(
            { jsonrpc: "2.0", id, error: { code: -32003, message: "forbidden: thread is not claimed by this key" } },
            { status: 403 }
          )
        }
      }
      const payload = await this.runMcpTool(name, args, boardName)
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload) }],
          structuredContent: payload
        }
      })
    }

    return Response.json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `method not found: ${rpc.method}` }
      },
      { status: 400 }
    )
  }

  private async runMcpTool(
    name: string,
    args: unknown,
    boardName: string
  ): Promise<unknown> {
    switch (name) {
      case "blank_snapshot":
        return await this.run(getSnapshot(boardName))
      case "blank_read": {
        const parsed = decodeThreadIdArgs(args)
        return await this.run(getThreadDetail(parsed.threadId))
      }
      case "blank_task_create": {
        const parsed = decodeCreateToolArgs(args)
        const result = await this.run(createThread(parsed))
        this.broadcast([result.event])
        return result
      }
      case "blank_task_claim": {
        const parsed = decodeClaimNextArgs(args)
        const result = await this.run(
          claimNextReady(
            parsed.actor,
            parsed.channelPrefix,
            parsed.label,
            parsed.leaseMs
          )
        )
        if (result) {
          await this.scheduleLeaseAlarm(result.leaseUntil)
          this.broadcast([result.event])
        }
        return result ?? { claimed: null }
      }
      case "blank_reply": {
        const parsed = decodeReplyToolArgs(args)
        const result = await this.run(
          replyThread(
            parsed.threadId,
            parsed.author !== undefined
              ? { body: parsed.body, author: parsed.author }
              : { body: parsed.body }
          )
        )
        if (result.thread.state === "claimed" && result.thread.leaseUntil !== null) {
          await this.scheduleLeaseAlarm(result.thread.leaseUntil)
        }
        this.broadcast([result.event])
        return result
      }
      case "blank_task_release": {
        const parsed = decodeReleaseToolArgs(args)
        const result = await this.run(
          releaseThread(
            parsed.threadId,
            parsed.reason !== undefined
              ? { actor: parsed.actor, reason: parsed.reason }
              : { actor: parsed.actor }
          )
        )
        this.broadcast([result.event])
        return result
      }
      case "blank_task_ask_human": {
        const parsed = decodeAskToolArgs(args)
        const result = await this.run(
          askHuman(parsed.threadId, {
            actor: parsed.actor,
            question: parsed.question
          })
        )
        this.broadcast([result.event])
        this.dispatchNeedsYouWebhook(boardName, result.thread, result.event)
        return result
      }
      case "blank_task_complete": {
        const parsed = decodeCompleteToolArgs(args)
        const result = await this.run(
          completeThread(parsed.threadId, {
            actor: parsed.actor,
            receipt: parsed.receipt
          })
        )
        this.broadcast([result.event, ...result.unlocked])
        return result
      }
      case "blank_wait": {
        const parsed = decodeWaitArgs(args)
        const events = await this.waitForEvents(
          parsed.afterSeq,
          parsed.threadId,
          parsed.mention,
          parsed.waitSeconds
        )
        return { events }
      }
      case "blank_heartbeat": {
        const parsed = decodeHeartbeatToolArgs(args)
        const result = await this.run(heartbeatAgent(parsed))
        if (result.extendedLeaseUntil !== null) {
          await this.scheduleLeaseAlarm(result.extendedLeaseUntil)
        }
        if (result.event) {
          this.broadcast([result.event])
        }
        return {
          agent: result.agent,
          extendedLeaseUntil: result.extendedLeaseUntil
        }
      }
      default:
        throw new BoardValidationError({ message: `unknown tool: ${name}` })
    }
  }
}
