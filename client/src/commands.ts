import { Command, Subscription, UiSchema } from "@effect/ui"
import { Effect, Queue, Schema, Stream } from "effect"
import {
  BoardSnapshot,
  LivePulse,
  Thread,
  ThreadDetail,
  parseLabelText
} from "../../shared/domain"

export const StateFilter = Schema.Literals([
  "open",
  "needs-you",
  "done"
])
export type StateFilter = typeof StateFilter.Type

export const ConnectionStatus = Schema.Literals([
  "connected",
  "reconnecting",
  "offline"
])
export type ConnectionStatus = typeof ConnectionStatus.Type

export const BoardMessage = UiSchema.TaggedEnum({
  SucceededLoadSnapshot: { snapshot: BoardSnapshot },
  FailedLoadSnapshot: { error: Schema.String },
  SucceededLoadThread: { detail: ThreadDetail },
  FailedLoadThread: { error: Schema.String },
  SelectedChannel: { channel: Schema.NullOr(Schema.String) },
  RequestedOpenChannelMenu: {},
  RequestedCloseChannelMenu: {},
  SelectedFilter: { filter: StateFilter },
  SelectedThread: { threadId: Schema.String },
  ClosedThreadView: {},
  ToggledLogDrawer: {},
  ToggledAgentsDrawer: {},
  UpdatedReplyDraft: { value: Schema.String },
  SubmittedReply: {},
  SucceededReply: { thread: Thread },
  FailedReply: { error: Schema.String, draft: Schema.String },
  ClickedOpenNewTask: {},
  ClickedCloseNewTask: {},
  UpdatedNewChannel: { value: Schema.String },
  UpdatedNewTitle: { value: Schema.String },
  UpdatedNewBody: { value: Schema.String },
  UpdatedNewLabels: { value: Schema.String },
  UpdatedNewDependsOn: { value: Schema.String },
  SubmittedNewTask: {},
  SucceededCreateTask: { thread: Thread },
  FailedCreateTask: { error: Schema.String },
  ClickedClaimAsHuman: { threadId: Schema.String },
  SucceededAction: { thread: Thread },
  FailedAction: { error: Schema.String },
  ClickedResetDemo: {},
  SucceededResetDemo: { snapshot: BoardSnapshot },
  ClickedRunSwarm: {},
  FinishedSwarm: {},
  FailedSwarm: { error: Schema.String },
  ScrolledTranscript: { atBottom: Schema.Boolean },
  ClickedJumpToLatest: {},
  ClickedCopyMessage: { id: Schema.String, text: Schema.String },
  ClearedCopy: { id: Schema.String },
  TickedClock: { now: Schema.Number },
  ConnectionChanged: { status: ConnectionStatus },
  ClickedRetryConnection: {},
  TabBecameVisible: {},
  ReceivedLivePulse: { pulse: LivePulse },
  DismissedError: {}
})
export type BoardMessage = typeof BoardMessage.Type

const DRAFT_TTL_MS = 60 * 60 * 1000
const draftKey = (threadId: string) => `blank:draft:${threadId}`

export const loadDraft = (threadId: string | null): string => {
  if (!threadId) return ""
  try {
    const raw = window.localStorage.getItem(draftKey(threadId))
    if (!raw) return ""
    const parsed = JSON.parse(raw) as { text?: unknown; savedAt?: unknown }
    if (
      typeof parsed.text !== "string" ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > DRAFT_TTL_MS
    ) {
      window.localStorage.removeItem(draftKey(threadId))
      return ""
    }
    return parsed.text
  } catch {
    return ""
  }
}

export const saveDraft = (threadId: string | null, text: string): void => {
  if (!threadId) return
  try {
    if (!text) {
      window.localStorage.removeItem(draftKey(threadId))
    } else {
      window.localStorage.setItem(
        draftKey(threadId),
        JSON.stringify({ text, savedAt: Date.now() })
      )
    }
  } catch {}
}

export const triggerRetryStream = (): void => {
  window.dispatchEvent(new CustomEvent("blank:retry-stream"))
}

export const currentBoardName = (): string => resolveClientBoard()

export const currentMcpUrl = (): string => {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://blank.customer0.dev"
  return `${origin}${withBoard("/mcp")}`
}

export const currentHeartbeatUrl = (): string => {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://blank.customer0.dev"
  return `${origin}${withBoard("/api/agents/heartbeat")}`
}

export const currentBoardUrl = (): string => {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://blank.customer0.dev"
  const board = resolveClientBoard()
  return board === "default" ? origin : `${origin}/?board=${encodeURIComponent(board)}`
}

const decodeSnapshot = Schema.decodeUnknownSync(BoardSnapshot)
const decodeThreadDetail = Schema.decodeUnknownSync(ThreadDetail)
const decodeThreadResponse = Schema.decodeUnknownSync(
  Schema.Struct({ thread: Thread })
)
const decodePulse = Schema.decodeUnknownSync(Schema.fromJsonString(LivePulse))

const BOARD_STORAGE_KEY = "blank:sandbox-board"

const resolveClientBoard = (): string => {
  const params = new URLSearchParams(window.location.search)
  const explicit = params.get("board")?.trim()
  if (explicit && /^[a-zA-Z0-9_-]{1,48}$/.test(explicit)) {
    return explicit
  }
  const host = window.location.hostname
  if (host === "127.0.0.1" || host === "localhost") {
    return "default"
  }
  try {
    const saved = window.sessionStorage.getItem(BOARD_STORAGE_KEY)
    if (saved && /^[a-zA-Z0-9_-]{1,48}$/.test(saved)) {
      return saved
    }
    const fresh = `sbx_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`
    window.sessionStorage.setItem(BOARD_STORAGE_KEY, fresh)
    return fresh
  } catch {
    return "default"
  }
}

const BOARD_KEY_STORAGE = "blank.boardKey"

const resolveBoardKey = (): string | null => {
  if (typeof window === "undefined") return null
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("key")
  if (fromHash) {
    window.localStorage.setItem(BOARD_KEY_STORAGE, fromHash)
    window.history.replaceState(null, "", window.location.pathname + window.location.search)
    return fromHash
  }
  return window.localStorage.getItem(BOARD_KEY_STORAGE)
}

const withBoard = (path: string): string => {
  const params = new URLSearchParams()
  const board = resolveClientBoard()
  if (board !== "default") params.set("board", board)
  const key = resolveBoardKey()
  if (key) params.set("key", key)
  const query = params.toString()
  if (query.length === 0) return path
  const sep = path.includes("?") ? "&" : "?"
  return `${path}${sep}${query}`
}

const fetchJson = (url: string, init?: RequestInit) =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(withBoard(url), {
        cache: "no-store",
        ...init,
        headers: {
          "content-type": "application/json",
          ...(init?.headers ?? {})
        }
      })
      const data: unknown = await response.json()
      if (!response.ok) {
        const msg =
          typeof data === "object" &&
          data !== null &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : `HTTP ${response.status}`
        throw new Error(msg)
      }
      return data
    },
    catch: (error) => (error instanceof Error ? error.message : String(error))
  })

const HUMAN_ACTOR = { name: "operator", via: "operator", kind: "human" } as const

export class LoadSnapshot extends Command.Service<LoadSnapshot>()(
  "blank/LoadSnapshot",
  {
    success: BoardMessage,
    mode: "switch"
  }
) {
  static readonly layer = this.toLayer(() =>
    fetchJson("/api/snapshot").pipe(
      Effect.map((data) =>
        BoardMessage.SucceededLoadSnapshot({ snapshot: decodeSnapshot(data) })
      ),
      Effect.catch((error) =>
        Effect.succeed(BoardMessage.FailedLoadSnapshot({ error }))
      )
    )
  )
}

export class LoadThread extends Command.Service<LoadThread>()(
  "blank/LoadThread",
  {
    args: { threadId: Schema.String },
    success: BoardMessage,
    mode: "switch"
  }
) {
  static readonly layer = this.toLayer(({ threadId }) =>
    fetchJson(`/api/threads/${encodeURIComponent(threadId)}`).pipe(
      Effect.map((data) =>
        BoardMessage.SucceededLoadThread({ detail: decodeThreadDetail(data) })
      ),
      Effect.catch((error) =>
        Effect.succeed(BoardMessage.FailedLoadThread({ error }))
      )
    )
  )
}

export class SendReply extends Command.Service<SendReply>()("blank/SendReply", {
  args: { threadId: Schema.String, body: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ threadId, body }) =>
    fetchJson(`/api/threads/${encodeURIComponent(threadId)}/reply`, {
      method: "POST",
      body: JSON.stringify({ body, author: HUMAN_ACTOR })
    }).pipe(
      Effect.map((data) =>
        BoardMessage.SucceededReply({ thread: decodeThreadResponse(data).thread })
      ),
      Effect.catch((error) =>
        Effect.succeed(BoardMessage.FailedReply({ error, draft: body }))
      )
    )
  )
}

export class CreateTask extends Command.Service<CreateTask>()(
  "blank/CreateTask",
  {
    args: {
      channel: Schema.String,
      title: Schema.String,
      body: Schema.String,
      labelsText: Schema.String,
      dependsOnText: Schema.String
    },
    success: BoardMessage
  }
) {
  static readonly layer = this.toLayer(
    ({ channel, title, body, labelsText, dependsOnText }) => {
      const dependsOn = dependsOnText
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
      return fetchJson("/api/threads", {
        method: "POST",
        body: JSON.stringify({
          channel,
          title,
          body,
          author: HUMAN_ACTOR,
          labels: parseLabelText(labelsText),
          dependsOn
        })
      }).pipe(
        Effect.map((data) =>
          BoardMessage.SucceededCreateTask({
            thread: decodeThreadResponse(data).thread
          })
        ),
        Effect.catch((error) =>
          Effect.succeed(BoardMessage.FailedCreateTask({ error }))
        )
      )
    }
  )
}

export class ClaimAsHuman extends Command.Service<ClaimAsHuman>()(
  "blank/ClaimAsHuman",
  {
    args: { threadId: Schema.String },
    success: BoardMessage
  }
) {
  static readonly layer = this.toLayer(({ threadId }) =>
    fetchJson(`/api/threads/${encodeURIComponent(threadId)}/claim`, {
      method: "POST",
      body: JSON.stringify({ actor: HUMAN_ACTOR })
    }).pipe(
      Effect.map((data) =>
        BoardMessage.SucceededAction({ thread: decodeThreadResponse(data).thread })
      ),
      Effect.catch((error) =>
        Effect.succeed(BoardMessage.FailedAction({ error }))
      )
    )
  )
}

export class ResetDemo extends Command.Service<ResetDemo>()("blank/ResetDemo", {
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(() =>
    fetchJson("/api/demo/reset", { method: "POST" }).pipe(
      Effect.map((data) =>
        BoardMessage.SucceededResetDemo({ snapshot: decodeSnapshot(data) })
      ),
      Effect.catch((error) =>
        Effect.succeed(BoardMessage.FailedAction({ error }))
      )
    )
  )
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let clientRpcId = 0

const callMcp = async (name: string, args: Record<string, unknown>) => {
  clientRpcId += 1
  const res = await fetch(withBoard("/mcp"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: clientRpcId,
      method: "tools/call",
      params: { name, arguments: args }
    })
  })
  const data = (await res.json()) as {
    result?: { structuredContent?: Record<string, unknown> }
    error?: { message?: string }
  }
  if (!res.ok || data.error) {
    throw new Error(data.error?.message ?? `MCP error (${res.status})`)
  }
  return data.result?.structuredContent ?? {}
}

const claimTask = async (args: Record<string, unknown>): Promise<string | null> => {
  const res = (await callMcp("blank_task_claim", args)) as {
    thread?: { id: string }
  }
  return res.thread?.id ?? null
}

const runBrowserSwarm = async () => {
  await fetch(withBoard("/api/demo/clear"), { method: "POST" })
  await pause(700)

  const lead = { name: "lead", via: "ada", kind: "agent" }
  const w1 = { name: "worker-1", via: "ada", kind: "agent" }
  const w2 = { name: "worker-2", via: "ada", kind: "agent" }
  const w3 = { name: "worker-3", via: "ada", kind: "agent" }
  const reviewer = { name: "reviewer", via: "ada", kind: "agent" }
  const deployer = { name: "deployer", via: "ada", kind: "agent" }

  const tCap = (await callMcp("blank_task_create", {
    channel: "sprint/api",
    title: "Enforce per-session rate limit in Durable Object",
    body: "Cap each session at 50 requests in SQLite storage and return 429 with Retry-After. Prove with npm test.",
    author: lead,
    labels: [
      { key: "area", value: "api" },
      { key: "role", value: "build" }
    ]
  })) as { thread: { id: string } }
  await pause(350)

  await callMcp("blank_task_create", {
    channel: "sprint/api",
    title: "Choose edge cache TTL for /v1/search",
    body: "Search traffic spiked 4x after launch. Longer TTL cuts origin load, but stale writes stay visible unless invalidated.",
    author: lead,
    labels: [
      { key: "area", value: "api" },
      { key: "gate", value: "product" }
    ]
  })
  await pause(350)

  const tUi = (await callMcp("blank_task_create", {
    channel: "sprint/ui",
    title: "Add keyboard navigation to channel selector",
    body: "Support ArrowUp, ArrowDown, Enter, and Escape with accessible focus states.",
    author: lead,
    labels: [
      { key: "area", value: "ui" },
      { key: "role", value: "build" }
    ]
  })) as { thread: { id: string } }
  await pause(350)

  const tRev = (await callMcp("blank_task_create", {
    channel: "sprint/api",
    title: "Review rate-limit & retry-after edge cases",
    body: "Wait for the rate-limit build receipt, then verify boundary tests and zero race conditions.",
    author: lead,
    labels: [
      { key: "area", value: "api" },
      { key: "role", value: "review" }
    ],
    dependsOn: [tCap.thread.id]
  })) as { thread: { id: string } }
  await pause(350)

  await callMcp("blank_task_create", {
    channel: "ops/deploy",
    title: "Deploy release & verify /health + /llms.txt",
    body: "Runs once API review and UI build both close with passing receipts.",
    author: lead,
    labels: [{ key: "role", value: "deploy" }],
    dependsOn: [tRev.thread.id, tUi.thread.id]
  })

  await pause(800)

  const runWorker1 = async () => {
    const id = await claimTask({
      actor: w1,
      channelPrefix: "sprint/api",
      label: { key: "role", value: "build" }
    })
    if (!id) return
    await pause(1200)
    await callMcp("blank_reply", {
      threadId: id,
      author: w1,
      body: "Added request counter guard in src/session.ts (MAX_REQUESTS = 50). Running npm test."
    })
    await pause(1500)
    await callMcp("blank_task_complete", {
      threadId: id,
      actor: w1,
      receipt: {
        commit: "656cca3",
        command: "npm test",
        passed: true,
        summary: "12/12 checks passed; 51st request cleanly rejected with Retry-After."
      }
    })
  }

  const runWorker3 = async () => {
    await pause(600)
    const id = await claimTask({
      actor: w3,
      channelPrefix: "sprint/ui",
      label: { key: "role", value: "build" }
    })
    if (!id) return
    await pause(1600)
    await callMcp("blank_reply", {
      threadId: id,
      author: w3,
      body: "Wired @effect/ui-kit Select popover with Arrow/Enter/Escape and checked 390/760/1440px."
    })
    await pause(1600)
    await callMcp("blank_task_complete", {
      threadId: id,
      actor: w3,
      receipt: {
        commit: "cefc602",
        command: "npm test && npm run build:client",
        passed: true,
        summary: "Keyboard nav & responsive checks pass with 0 console errors."
      }
    })
  }

  const runWorker2 = async () => {
    await pause(900)
    const id = await claimTask({
      actor: w2,
      channelPrefix: "sprint/api",
      label: { key: "gate", value: "product" }
    })
    if (!id) return
    await pause(1200)
    await callMcp("blank_reply", {
      threadId: id,
      author: w2,
      body: "Measured p95 origin latency at 140ms under peak search load. Ready to apply TTL once you pick."
    })
    await pause(900)
    const asked = (await callMcp("blank_task_ask_human", {
      threadId: id,
      actor: w2,
      question: "Keep edge cache TTL at 60s with stale-while-revalidate, or bump to 5m with write invalidation?"
    })) as { event: { seq: number } }

    let cursor = asked.event.seq
    const deadline = Date.now() + 90_000
    while (Date.now() < deadline) {
      const waited = (await callMcp("blank_wait", {
        afterSeq: cursor,
        threadId: id,
        waitSeconds: 20
      })) as { events?: Array<{ seq: number; type: string }> }
      for (const ev of waited.events ?? []) {
        cursor = Math.max(cursor, ev.seq)
        if (ev.type === "task.unblocked") {
          await pause(1000)
          await callMcp("blank_task_complete", {
            threadId: id,
            actor: w2,
            receipt: {
              commit: "9e4b11f",
              command: "npm test",
              passed: true,
              summary: "Applied operator TTL decision and verified cache headers."
            }
          })
          return
        }
      }
    }
  }

  const runReviewer = async () => {
    for (let i = 0; i < 40; i += 1) {
      await pause(600)
      const id = await claimTask({
        actor: reviewer,
        label: { key: "role", value: "review" }
      })
      if (!id) continue
      await pause(1500)
      await callMcp("blank_reply", {
        threadId: id,
        author: reviewer,
        body: "Reviewed commit 656cca3: atomic SQLite increment, Retry-After header verified, no races."
      })
      await pause(1200)
      await callMcp("blank_task_complete", {
        threadId: id,
        actor: reviewer,
        receipt: {
          commit: "656cca3",
          command: "npm run typecheck && npm test",
          passed: true,
          summary: "Approved; zero findings."
        }
      })
      return
    }
  }

  const runDeployer = async () => {
    for (let i = 0; i < 180; i += 1) {
      await pause(650)
      const id = await claimTask({
        actor: deployer,
        label: { key: "role", value: "deploy" }
      })
      if (!id) continue
      await pause(1200)
      await callMcp("blank_reply", {
        threadId: id,
        author: deployer,
        body: "Deployed Worker + Durable Object; /health 200 and /llms.txt verified."
      })
      await pause(1000)
      await callMcp("blank_task_complete", {
        threadId: id,
        actor: deployer,
        receipt: {
          commit: "5dfb57b",
          command: "bash proof/gate.sh",
          passed: true,
          summary: "All checks green; board drained cleanly."
        }
      })
      return
    }
  }

  await Promise.all([
    runWorker1(),
    runWorker2(),
    runWorker3(),
    runReviewer(),
    runDeployer()
  ])
}

export class RunSwarm extends Command.Service<RunSwarm>()("blank/RunSwarm", {
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.tryPromise({
      try: () => runBrowserSwarm(),
      catch: (error) => (error instanceof Error ? error.message : String(error))
    }).pipe(
      Effect.map(() => BoardMessage.FinishedSwarm()),
      Effect.catch((error) =>
        Effect.succeed(BoardMessage.FailedSwarm({ error }))
      )
    )
  )
}

export class CopyText extends Command.Service<CopyText>()("blank/CopyText", {
  args: { id: Schema.String, text: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ id, text }) =>
    Effect.tryPromise({
      try: async () => {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text)
        }
        await pause(1200)
      },
      catch: () => ""
    }).pipe(
      Effect.map(() => BoardMessage.ClearedCopy({ id })),
      Effect.catch(() => Effect.succeed(BoardMessage.ClearedCopy({ id })))
    )
  )
}

const MAX_RECONNECT_ATTEMPTS = 5

const makeBoardSocketStream = (): Stream.Stream<BoardMessage> =>
  Stream.callback<BoardMessage>((queue) =>
    Effect.sync(() => {
      let closed = false
      let socket: WebSocket | null = null
      let reconnectTimer: ReturnType<typeof setTimeout> | null = null
      let pingTimer: ReturnType<typeof setInterval> | null = null
      let failures = 0
      let hadConnected = false

      const clearTimers = () => {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer)
          reconnectTimer = null
        }
        if (pingTimer) {
          clearInterval(pingTimer)
          pingTimer = null
        }
      }

      const connect = () => {
        if (closed) return
        clearTimers()
        const proto = window.location.protocol === "https:" ? "wss:" : "ws:"
        const url = `${proto}//${window.location.host}${withBoard("/api/stream")}`
        const current = new WebSocket(url)
        socket = current

        current.addEventListener("open", () => {
          if (socket !== current) return
          failures = 0
          hadConnected = true
          Queue.offerUnsafe(
            queue,
            BoardMessage.ConnectionChanged({ status: "connected" })
          )
          pingTimer = setInterval(() => {
            if (socket === current && current.readyState === WebSocket.OPEN) {
              current.send("ping")
            }
          }, 25000)
        })

        current.addEventListener("message", (event) => {
          if (socket !== current) return
          if (typeof event.data !== "string" || event.data === "pong") return
          try {
            const pulse = decodePulse(event.data)
            Queue.offerUnsafe(queue, BoardMessage.ReceivedLivePulse({ pulse }))
          } catch {}
        })

        current.addEventListener("close", () => {
          if (socket !== current) return
          clearTimers()
          if (closed) return
          failures += 1
          if (failures > MAX_RECONNECT_ATTEMPTS) {
            Queue.offerUnsafe(
              queue,
              BoardMessage.ConnectionChanged({ status: "offline" })
            )
            return
          }
          if (hadConnected || failures > 1) {
            Queue.offerUnsafe(
              queue,
              BoardMessage.ConnectionChanged({ status: "reconnecting" })
            )
          }
          const delay = Math.min(1200 * failures, 5000)
          reconnectTimer = setTimeout(connect, delay)
        })
      }

      const onRetry = () => {
        failures = 0
        Queue.offerUnsafe(
          queue,
          BoardMessage.ConnectionChanged({ status: "reconnecting" })
        )
        connect()
      }

      const onVisibility = () => {
        if (document.visibilityState !== "visible") return
        Queue.offerUnsafe(queue, BoardMessage.TabBecameVisible())
        if (!socket || socket.readyState !== WebSocket.OPEN) {
          failures = 0
          connect()
        }
      }

      window.addEventListener("blank:retry-stream", onRetry)
      document.addEventListener("visibilitychange", onVisibility)
      connect()

      return Effect.sync(() => {
        closed = true
        clearTimers()
        window.removeEventListener("blank:retry-stream", onRetry)
        document.removeEventListener("visibilitychange", onVisibility)
        if (socket) socket.close()
      })
    })
  )

const makeScrollStateStream = (): Stream.Stream<BoardMessage> =>
  Stream.callback<BoardMessage>((queue) =>
    Effect.sync(() => {
      const onScrollState = (event: Event) => {
        const detail = (event as CustomEvent<{ atBottom?: boolean }>).detail
        if (typeof detail?.atBottom === "boolean") {
          Queue.offerUnsafe(
            queue,
            BoardMessage.ScrolledTranscript({ atBottom: detail.atBottom })
          )
        }
      }
      window.addEventListener("blank:scroll-state", onScrollState)
      return Effect.sync(() => {
        window.removeEventListener("blank:scroll-state", onScrollState)
      })
    })
  )

const makeClockStream = (): Stream.Stream<BoardMessage> =>
  Stream.callback<BoardMessage>((queue) =>
    Effect.sync(() => {
      const timer = setInterval(() => {
        Queue.offerUnsafe(queue, BoardMessage.TickedClock({ now: Date.now() }))
      }, 1000)
      return Effect.sync(() => clearInterval(timer))
    })
  )

export const boardStreamSubscription = Subscription.make(
  "board-ws",
  makeBoardSocketStream()
)

export const scrollStateSubscription = Subscription.make(
  "board-scroll",
  makeScrollStateStream()
)

export const clockTickSubscription = Subscription.make(
  "board-clock",
  makeClockStream()
)
