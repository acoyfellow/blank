import type { Actor, BoardEvent, Thread } from "../shared/domain"

export interface NeedsYouWebhookPayload {
  readonly event: "task.needs_you"
  readonly board: string
  readonly seq: number
  readonly threadId: string
  readonly channel: string
  readonly title: string
  readonly question: string
  readonly actor: Actor
  readonly createdAt: number
}

export const buildNeedsYouPayload = (
  board: string,
  thread: Thread,
  event: BoardEvent
): NeedsYouWebhookPayload => ({
  event: "task.needs_you",
  board,
  seq: event.seq,
  threadId: thread.id,
  channel: thread.channel,
  title: thread.title,
  question: thread.needsYouReason ?? event.summary,
  actor: event.actor,
  createdAt: event.createdAt
})

export const isAllowedWebhookUrl = (raw: string): boolean => {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === "https:") return true
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    ) {
      return true
    }
    return false
  } catch {
    return false
  }
}

export const sendNeedsYouWebhook = async (
  url: string,
  token: string | undefined,
  payload: NeedsYouWebhookPayload,
  fetcher: typeof fetch = fetch
): Promise<{ readonly ok: boolean; readonly status: number }> => {
  if (!isAllowedWebhookUrl(url)) {
    return { ok: false, status: 0 }
  }
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-blank-event": payload.event
  }
  if (token && token.trim().length > 0) {
    headers.authorization = `Bearer ${token.trim()}`
  }
  try {
    const res = await fetcher(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    })
    return { ok: res.ok, status: res.status }
  } catch {
    return { ok: false, status: 0 }
  }
}
