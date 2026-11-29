import { describe, expect, it } from "@effect/vitest"
import {
  buildNeedsYouPayload,
  isAllowedWebhookUrl,
  sendNeedsYouWebhook
} from "../worker/webhook"

const sampleThread = {
  id: "thr_abc123",
  channel: "sprint/api",
  title: "Choose edge cache TTL",
  state: "needs-you" as const,
  labels: [],
  assignee: { name: "worker-2", via: "operator", kind: "agent" as const },
  leaseUntil: null,
  dependsOn: [],
  receipt: null,
  needsYouReason: "Keep 60s SWR or bump to 5m?",
  messageCount: 2,
  lastLine: "Keep 60s SWR or bump to 5m?",
  createdAt: 1000,
  updatedAt: 2000
}

const sampleEvent = {
  seq: 42,
  type: "task.needs_you",
  channel: "sprint/api",
  threadId: "thr_abc123",
  actor: { name: "worker-2", via: "operator", kind: "agent" as const, model: "claude-sonnet-4" },
  summary: 'worker-2 via operator needs you on "Choose edge cache TTL"',
  createdAt: 2000
}

describe("worker/webhook", () => {
  it("allows https and localhost urls and rejects plain http remote urls", () => {
    expect(isAllowedWebhookUrl("https://hooks.example.com/blank")).toBe(true)
    expect(isAllowedWebhookUrl("http://127.0.0.1:8787/hook")).toBe(true)
    expect(isAllowedWebhookUrl("http://hooks.example.com/blank")).toBe(false)
    expect(isAllowedWebhookUrl("javascript:alert(1)")).toBe(false)
  })

  it("builds a structured needs-you payload and sends bearer header when configured", async () => {
    const payload = buildNeedsYouPayload("default", sampleThread, sampleEvent)
    expect(payload.event).toBe("task.needs_you")
    expect(payload.seq).toBe(42)
    expect(payload.question).toBe("Keep 60s SWR or bump to 5m?")
    expect(payload.actor.model).toBe("claude-sonnet-4")

    let capturedUrl = ""
    let capturedAuth = ""
    let capturedEvent = ""
    let capturedBody = ""

    const fakeFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input)
      const headers = new Headers(init?.headers)
      capturedAuth = headers.get("authorization") ?? ""
      capturedEvent = headers.get("x-blank-event") ?? ""
      capturedBody = String(init?.body ?? "")
      return new Response("ok", { status: 200 })
    }

    const res = await sendNeedsYouWebhook(
      "https://hooks.example.com/blank",
      "secret-token-123",
      payload,
      fakeFetch
    )
    expect(res).toEqual({ ok: true, status: 200 })
    expect(capturedUrl).toBe("https://hooks.example.com/blank")
    expect(capturedAuth).toBe("Bearer secret-token-123")
    expect(capturedEvent).toBe("task.needs_you")
    expect(JSON.parse(capturedBody).threadId).toBe("thr_abc123")
  })
})
