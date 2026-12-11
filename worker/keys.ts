import { Schema } from "effect"
import type { Actor } from "../shared/domain"

export const KEY_PREFIX = "blk"
export const KEY_VIA = "blank-key"

export const KeyRole = Schema.Literals(["owner", "lead", "worker"])
export type KeyRole = typeof KeyRole.Type

export const MintKeyInput = Schema.Struct({
  name: Schema.String,
  role: Schema.optional(KeyRole)
})
export type MintKeyInput = typeof MintKeyInput.Type

export interface ParsedKey {
  readonly board: string
  readonly keyId: string
  readonly secret: string
}

export interface KeyPrincipal {
  readonly kind: "key"
  readonly keyId: string
  readonly name: string
  readonly role: KeyRole
}

export interface OperatorPrincipal {
  readonly kind: "operator"
}

export type Principal = KeyPrincipal | OperatorPrincipal

export const OPERATOR: OperatorPrincipal = { kind: "operator" }

const BOARD_RE = /^[a-zA-Z0-9_-]{1,48}$/
const KEY_ID_RE = /^[a-f0-9]{12}$/
const SECRET_RE = /^[a-f0-9]{48}$/
const AGENT_NAME_RE = /^[a-zA-Z0-9_.-]{1,40}$/

export const isValidAgentName = (name: string): boolean => AGENT_NAME_RE.test(name)

const randomHex = (bytes: number): string =>
  [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")

export const formatKey = (key: ParsedKey): string =>
  `${KEY_PREFIX}.${key.board}.${key.keyId}.${key.secret}`

export const generateKey = (board: string): ParsedKey => ({
  board,
  keyId: randomHex(6),
  secret: randomHex(24)
})

export const parseKey = (raw: string): ParsedKey | null => {
  const parts = raw.trim().split(".")
  if (parts.length !== 4 || parts[0] !== KEY_PREFIX) return null
  const [, board, keyId, secret] = parts as [string, string, string, string]
  if (!BOARD_RE.test(board) || !KEY_ID_RE.test(keyId) || !SECRET_RE.test(secret)) {
    return null
  }
  return { board, keyId, secret }
}

export const bearerToken = (request: Request): string | null => {
  const auth = request.headers.get("authorization") ?? ""
  if (!auth.toLowerCase().startsWith("bearer ")) return null
  const token = auth.slice(7).trim()
  return token.length > 0 ? token : null
}

export const hashSecret = async (secret: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export const constantTimeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export const keyActor = (principal: KeyPrincipal, model?: string): Actor => ({
  name: principal.name,
  via: KEY_VIA,
  kind: "agent",
  ...(model && model.trim().length > 0 ? { model: model.trim() } : {})
})

export const sameActor = (a: Actor | null, b: Actor): boolean =>
  a !== null && a.name === b.name && a.via === b.via

const ACTOR_FIELDS = ["actor", "author"] as const

export const bindActorFields = (
  args: unknown,
  principal: KeyPrincipal
): Record<string, unknown> => {
  const source = typeof args === "object" && args !== null ? (args as Record<string, unknown>) : {}
  const bound: Record<string, unknown> = { ...source }
  for (const field of ACTOR_FIELDS) {
    const claimed = source[field]
    const model =
      typeof claimed === "object" && claimed !== null && typeof (claimed as { model?: unknown }).model === "string"
        ? ((claimed as { model: string }).model)
        : undefined
    bound[field] = keyActor(principal, model)
  }
  return bound
}

const WORKER_TOOLS = new Set([
  "blank_snapshot",
  "blank_read",
  "blank_task_claim",
  "blank_reply",
  "blank_task_ask_human",
  "blank_task_complete",
  "blank_wait",
  "blank_task_release",
  "blank_heartbeat"
])

const LEAD_TOOLS = new Set([...WORKER_TOOLS, "blank_task_create"])

export const OWNED_THREAD_TOOLS = new Set([
  "blank_reply",
  "blank_task_ask_human",
  "blank_task_complete",
  "blank_task_release"
])

export const actsAsOperator = (principal: Principal): boolean =>
  principal.kind === "operator" || principal.role === "owner"

export const toolAllowed = (principal: Principal, tool: string): boolean => {
  if (principal.kind === "operator" || principal.role === "owner") return true
  return (principal.role === "lead" ? LEAD_TOOLS : WORKER_TOOLS).has(tool)
}

export const requiresOwnership = (principal: Principal, tool: string): boolean =>
  principal.kind === "key" && principal.role === "worker" && OWNED_THREAD_TOOLS.has(tool)

const KEY_READ_PATHS = [/^\/api\/snapshot$/, /^\/api\/events$/, /^\/api\/agents$/, /^\/api\/threads\/[^/]+$/]

export const restAllowed = (principal: Principal, method: string, path: string): boolean => {
  if (actsAsOperator(principal)) return true
  if (path === "/mcp") return method === "POST"
  if (path === "/api/stream") return true
  return method === "GET" && KEY_READ_PATHS.some((re) => re.test(path))
}
