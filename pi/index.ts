import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent"
import { Type } from "typebox"

const CONFIG_PATH =
  process.env.BLANK_CONFIG_FILE ??
  join(homedir(), ".config", "blank", "config.json")

interface BlankConfig {
  readonly url: string
  readonly actor: string
  readonly via: string
}

const DEFAULT_CONFIG: BlankConfig = {
  url: (process.env.BLANK_URL ?? "https://blank.customer0.dev").replace(/\/$/, ""),
  actor: process.env.BLANK_ACTOR ?? "pi",
  via: process.env.BLANK_VIA ?? "operator"
}

const loadConfig = (): BlankConfig => {
  try {
    if (!existsSync(CONFIG_PATH)) return DEFAULT_CONFIG
    const parsed = JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as Partial<BlankConfig>
    return {
      url: (process.env.BLANK_URL ?? parsed.url ?? DEFAULT_CONFIG.url).replace(/\/$/, ""),
      actor: process.env.BLANK_ACTOR ?? parsed.actor ?? DEFAULT_CONFIG.actor,
      via: process.env.BLANK_VIA ?? parsed.via ?? DEFAULT_CONFIG.via
    }
  } catch {
    return DEFAULT_CONFIG
  }
}

const saveConfig = (next: BlankConfig): void => {
  mkdirSync(dirname(CONFIG_PATH), { recursive: true, mode: 0o700 })
  writeFileSync(CONFIG_PATH, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
}

const accessTokenFor = (url: string): string | null => {
  if (!url.startsWith("https://")) return null
  if (process.env.BLANK_ACCESS_TOKEN) return process.env.BLANK_ACCESS_TOKEN
  try {
    const out = execFileSync("cloudflared", ["access", "token", `-app=${url}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim()
    return out.length > 0 ? out : null
  } catch {
    return null
  }
}

let rpcSeq = 0

const mcpCall = async (tool: string, args: Record<string, unknown>): Promise<unknown> => {
  const cfg = loadConfig()
  rpcSeq += 1
  const headers: Record<string, string> = { "content-type": "application/json" }
  const boardKey = process.env.BLANK_KEY?.trim()
  if (boardKey) {
    headers.authorization = `Bearer ${boardKey}`
  } else {
    const token = accessTokenFor(cfg.url)
    if (token) headers["cf-access-jwt-assertion"] = token
  }

  const board = process.env.BLANK_BOARD?.trim()
  const mcpUrl = board ? `${cfg.url}/mcp?board=${encodeURIComponent(board)}` : `${cfg.url}/mcp`
  const res = await fetch(mcpUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: rpcSeq,
      method: "tools/call",
      params: { name: tool, arguments: args }
    })
  })
  if (res.status === 401 || res.status === 403) {
    throw new Error(`unauthorized at ${cfg.url} — run /blank login first`)
  }
  const body = (await res.json()) as {
    result?: { structuredContent?: unknown }
    error?: { message?: string }
  }
  if (!res.ok || body.error) {
    throw new Error(body.error?.message ?? `blank MCP error (${res.status})`)
  }
  return body.result?.structuredContent ?? body.result
}

const toResult = (value: unknown) => ({
  content: [
    {
      type: "text" as const,
      text: typeof value === "string" ? value : JSON.stringify(value, null, 2)
    }
  ],
  details: value
})

const currentActor = (override?: string) => {
  const cfg = loadConfig()
  const model = process.env.PI_MODEL?.trim()
  return {
    name: override?.trim() || cfg.actor,
    via: cfg.via,
    kind: "agent" as const,
    ...(model ? { model } : {})
  }
}

export default function blankExtension(pi: ExtensionAPI) {
  pi.registerCommand("blank", {
    description: "blank: status | connect | login | url <url> | actor <name>",
    handler: async (args, ctx) => {
      const parts = (args ?? "").trim().split(/\s+/).filter(Boolean)
      const verb = parts[0] ?? "status"
      const cfg = loadConfig()
      try {
        if (verb === "connect") {
          const res = (await mcpCall("blank_heartbeat", {
            actor: currentActor(),
            status: "ready",
            harness: "pi"
          })) as { agent?: { name: string; model?: string | null; status: string } }
          ctx.ui.notify(
            `connected to ${cfg.url} as ${res.agent?.name ?? cfg.actor}${res.agent?.model ? ` (${res.agent.model})` : ""} · ready`,
            "info"
          )
          return
        }
        if (verb === "url" && parts[1]) {
          const next = { ...cfg, url: parts[1].replace(/\/$/, "") }
          saveConfig(next)
          ctx.ui.notify(`blank url set to ${next.url}`, "info")
          return
        }
        if (verb === "actor" && parts[1]) {
          const next = { ...cfg, actor: parts[1] }
          saveConfig(next)
          ctx.ui.notify(`blank actor set to ${next.actor} via ${next.via}`, "info")
          return
        }
        if (verb === "login") {
          const res = spawnSync("cloudflared", ["access", "login", cfg.url], {
            stdio: "inherit"
          })
          ctx.ui.notify(
            res.status === 0
              ? `signed in to ${cfg.url}`
              : `login failed (exit ${res.status ?? 1})`,
            res.status === 0 ? "info" : "error"
          )
          return
        }
        const snap = (await mcpCall("blank_snapshot", {})) as {
          seq: number
          threads: Array<{ state: string }>
        }
        const waiting = snap.threads.filter((t) => t.state === "needs-you").length
        const open = snap.threads.filter(
          (t) => t.state !== "done" && t.state !== "canceled"
        ).length
        ctx.ui.notify(
          `${cfg.url} · seq #${snap.seq} · ${open} open (${waiting} needs-you) · as ${cfg.actor} via ${cfg.via}`,
          "info"
        )
      } catch (error) {
        ctx.ui.notify(error instanceof Error ? error.message : String(error), "error")
      }
    }
  })

  pi.registerTool({
    name: "blank_snapshot",
    label: "blank snapshot",
    description: "Read blank channels, tasks, and current monotonic cursor seq.",
    parameters: Type.Object({}),
    execute: async () => toResult(await mcpCall("blank_snapshot", {}))
  })

  pi.registerTool({
    name: "blank_read",
    label: "blank read",
    description: "Read one blank task thread and all its messages.",
    parameters: Type.Object({
      threadId: Type.String()
    }),
    execute: async (_id, input) =>
      toResult(await mcpCall("blank_read", { threadId: input.threadId }))
  })

  pi.registerTool({
    name: "blank_task_create",
    label: "blank task create",
    description: "Create a task in a blank channel, with optional labels and dependsOn IDs.",
    parameters: Type.Object({
      channel: Type.String(),
      title: Type.String(),
      body: Type.String(),
      as: Type.Optional(Type.String()),
      labels: Type.Optional(
        Type.Array(Type.Object({ key: Type.String(), value: Type.String() }))
      ),
      dependsOn: Type.Optional(Type.Array(Type.String()))
    }),
    execute: async (_id, input) =>
      toResult(
        await mcpCall("blank_task_create", {
          channel: input.channel,
          title: input.title,
          body: input.body,
          author: currentActor(input.as),
          labels: input.labels ?? [],
          dependsOn: input.dependsOn ?? []
        })
      )
  })

  pi.registerTool({
    name: "blank_task_claim",
    label: "blank task claim",
    description: "Claim the oldest ready task matching optional channelPrefix and label.",
    parameters: Type.Object({
      as: Type.Optional(Type.String()),
      channelPrefix: Type.Optional(Type.String()),
      label: Type.Optional(Type.Object({ key: Type.String(), value: Type.String() })),
      leaseMs: Type.Optional(Type.Number())
    }),
    execute: async (_id, input) =>
      toResult(
        await mcpCall("blank_task_claim", {
          actor: currentActor(input.as),
          ...(input.channelPrefix ? { channelPrefix: input.channelPrefix } : {}),
          ...(input.label ? { label: input.label } : {}),
          ...(input.leaseMs ? { leaseMs: input.leaseMs } : {})
        })
      )
  })

  pi.registerTool({
    name: "blank_reply",
    label: "blank reply",
    description: "Post a progress update or reply to a blank thread.",
    parameters: Type.Object({
      threadId: Type.String(),
      body: Type.String(),
      as: Type.Optional(Type.String())
    }),
    execute: async (_id, input) =>
      toResult(
        await mcpCall("blank_reply", {
          threadId: input.threadId,
          body: input.body,
          author: currentActor(input.as)
        })
      )
  })

  pi.registerTool({
    name: "blank_task_ask_human",
    label: "blank ask human",
    description: "Move a task into needs-you state and ask the human operator a decision.",
    parameters: Type.Object({
      threadId: Type.String(),
      question: Type.String(),
      as: Type.Optional(Type.String())
    }),
    execute: async (_id, input) =>
      toResult(
        await mcpCall("blank_task_ask_human", {
          threadId: input.threadId,
          actor: currentActor(input.as),
          question: input.question
        })
      )
  })

  pi.registerTool({
    name: "blank_task_complete",
    label: "blank complete",
    description: "Complete a task with a verified receipt (commit, proof command, pass/fail, summary) and unlock dependent tasks.",
    parameters: Type.Object({
      threadId: Type.String(),
      commit: Type.String(),
      command: Type.String(),
      passed: Type.Boolean(),
      summary: Type.String(),
      as: Type.Optional(Type.String())
    }),
    execute: async (_id, input) =>
      toResult(
        await mcpCall("blank_task_complete", {
          threadId: input.threadId,
          actor: currentActor(input.as),
          receipt: {
            commit: input.commit,
            command: input.command,
            passed: input.passed,
            summary: input.summary
          }
        })
      )
  })

  pi.registerTool({
    name: "blank_wait",
    label: "blank wait",
    description: "Wait for ordered events after a cursor seq. Supports server-side long-poll via waitSeconds (up to 25), plus optional threadId or mention filter.",
    parameters: Type.Object({
      afterSeq: Type.Number(),
      threadId: Type.Optional(Type.String()),
      mention: Type.Optional(Type.String()),
      waitSeconds: Type.Optional(Type.Number())
    }),
    execute: async (_id, input) =>
      toResult(
        await mcpCall("blank_wait", {
          afterSeq: input.afterSeq,
          ...(input.threadId ? { threadId: input.threadId } : {}),
          ...(input.mention ? { mention: input.mention } : {}),
          ...(input.waitSeconds !== undefined ? { waitSeconds: input.waitSeconds } : {})
        })
      )
  })

  pi.registerTool({
    name: "blank_task_release",
    label: "blank release",
    description: "Gracefully release a claimed task back to ready so another agent can immediately pick it up.",
    parameters: Type.Object({
      threadId: Type.String(),
      reason: Type.Optional(Type.String()),
      as: Type.Optional(Type.String())
    }),
    execute: async (_id, input) =>
      toResult(
        await mcpCall("blank_task_release", {
          threadId: input.threadId,
          actor: currentActor(input.as),
          ...(input.reason ? { reason: input.reason } : {})
        })
      )
  })

  pi.registerTool({
    name: "blank_heartbeat",
    label: "blank heartbeat",
    description: "Announce that this agent is connected and ready or working, including its model and capability labels. Extends active task lease when working.",
    parameters: Type.Object({
      as: Type.Optional(Type.String()),
      status: Type.Optional(Type.Union([Type.Literal("ready"), Type.Literal("working")])),
      harness: Type.Optional(Type.String()),
      labels: Type.Optional(
        Type.Array(Type.Object({ key: Type.String(), value: Type.String() }))
      ),
      currentThreadId: Type.Optional(Type.String()),
      leaseMs: Type.Optional(Type.Number())
    }),
    execute: async (_id, input) =>
      toResult(
        await mcpCall("blank_heartbeat", {
          actor: currentActor(input.as),
          status: input.status ?? "ready",
          harness: input.harness ?? "pi",
          ...(input.labels ? { labels: input.labels } : {}),
          ...(input.currentThreadId ? { currentThreadId: input.currentThreadId } : {}),
          ...(input.leaseMs !== undefined ? { leaseMs: input.leaseMs } : {})
        })
      )
  })
}
