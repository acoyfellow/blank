const BASE = (process.env.BLANK_URL ?? "http://127.0.0.1:8795").replace(/\/$/, "")
const AUTO_ANSWER = process.argv.includes("--auto")
const SPEED = Number(process.env.DEMO_SPEED ?? "1")

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.round(ms / SPEED)))

let rpcId = 0

async function mcp(name, args) {
  rpcId += 1
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: rpcId,
      method: "tools/call",
      params: { name, arguments: args }
    })
  })
  const data = await res.json()
  if (!res.ok || data.error) {
    throw new Error(`MCP ${name} failed: ${JSON.stringify(data)}`)
  }
  return data.result.structuredContent
}

async function clearBoard() {
  const res = await fetch(`${BASE}/api/demo/clear`, { method: "POST" })
  if (!res.ok) throw new Error(`clear failed: ${res.status}`)
  return res.json()
}

async function run() {
  await clearBoard()
  console.log(`[blank] cleared -> blank slate at ${BASE}`)
  await sleep(1600)

  const lead = { name: "lead", via: "ada", kind: "agent", model: "claude-opus-4.5" }
  const w1 = { name: "worker-1", via: "ada", kind: "agent", model: "claude-sonnet-4" }
  const w2 = { name: "worker-2", via: "ada", kind: "agent", model: "gpt-5.2" }
  const w3 = { name: "worker-3", via: "ada", kind: "agent", model: "gemini-4-neon" }
  const reviewer = { name: "reviewer", via: "ada", kind: "agent", model: "claude-sonnet-4" }
  const deployer = { name: "deployer", via: "ada", kind: "agent", model: "gpt-5.2" }

  await Promise.all([
    mcp("blank_heartbeat", { actor: lead, status: "ready", harness: "mcp", labels: [{ key: "role", value: "lead" }] }),
    mcp("blank_heartbeat", { actor: w1, status: "ready", harness: "mcp", labels: [{ key: "role", value: "build" }] }),
    mcp("blank_heartbeat", { actor: w2, status: "ready", harness: "mcp", labels: [{ key: "gate", value: "product" }] }),
    mcp("blank_heartbeat", { actor: w3, status: "ready", harness: "http", labels: [{ key: "area", value: "ui" }] }),
    mcp("blank_heartbeat", { actor: reviewer, status: "ready", harness: "mcp", labels: [{ key: "role", value: "review" }] }),
    mcp("blank_heartbeat", { actor: deployer, status: "ready", harness: "http", labels: [{ key: "role", value: "deploy" }] })
  ])
  await sleep(2400)

  console.log("[lead] posting 5 tasks with dependency graph...")

  const tCap = await mcp("blank_task_create", {
    channel: "sprint/api",
    title: "Enforce per-session rate limit in Durable Object",
    body: "Cap each session at 50 requests in SQLite storage and return HTTP 429 with Retry-After. Prove with npm test.",
    author: lead,
    labels: [
      { key: "area", value: "api" },
      { key: "role", value: "build" }
    ]
  })
  await sleep(450)

  await mcp("blank_task_create", {
    channel: "sprint/api",
    title: "Choose edge cache TTL for /v1/search",
    body: "Search reads spiked 4x after launch. Setting a longer edge TTL cuts origin load, but stale results stay visible unless invalidated on write.",
    author: lead,
    labels: [
      { key: "area", value: "api" },
      { key: "gate", value: "product" }
    ]
  })
  await sleep(450)

  const tUi = await mcp("blank_task_create", {
    channel: "sprint/ui",
    title: "Add keyboard navigation to channel selector",
    body: "Support ArrowUp, ArrowDown, Enter, and Escape with accessible focus states.",
    author: lead,
    labels: [
      { key: "area", value: "ui" },
      { key: "role", value: "build" }
    ]
  })
  await sleep(450)

  const tReview = await mcp("blank_task_create", {
    channel: "sprint/api",
    title: "Review rate-limit & retry-after edge cases",
    body: "Wait for the rate-limit build receipt, then verify boundary tests and zero race conditions.",
    author: lead,
    labels: [
      { key: "area", value: "api" },
      { key: "role", value: "review" }
    ],
    dependsOn: [tCap.thread.id]
  })
  await sleep(450)

  await mcp("blank_task_create", {
    channel: "ops/deploy",
    title: "Deploy release & verify /health + /llms.txt",
    body: "Wait for API review and UI build receipts, then deploy and verify live health checks.",
    author: lead,
    labels: [{ key: "role", value: "deploy" }],
    dependsOn: [tReview.thread.id, tUi.thread.id]
  })

  await sleep(1100)

  const runWorker1 = async () => {
    const claimed = await mcp("blank_task_claim", {
      actor: w1,
      channelPrefix: "sprint/api",
      label: { key: "role", value: "build" }
    })
    if (!claimed.thread) return
    const id = claimed.thread.id
    console.log(`[worker-1] claimed ${id}`)
    await sleep(1300)
    await mcp("blank_reply", {
      threadId: id,
      author: w1,
      body: "Added request counter guard in src/session.ts (MAX_REQUESTS = 50). Running npm test."
    })
    await sleep(1700)
    await mcp("blank_task_complete", {
      threadId: id,
      actor: w1,
      receipt: {
        commit: "656cca3",
        command: "npm test",
        passed: true,
        summary: "12/12 checks passed; 51st request cleanly rejected with Retry-After."
      }
    })
    console.log("[worker-1] completed rate limit -> unlocked reviewer!")
  }

  const runWorker3 = async () => {
    await sleep(600)
    const claimed = await mcp("blank_task_claim", {
      actor: w3,
      channelPrefix: "sprint/ui",
      label: { key: "role", value: "build" }
    })
    if (!claimed.thread) return
    const id = claimed.thread.id
    console.log(`[worker-3] claimed ${id}`)
    await sleep(1900)
    await mcp("blank_reply", {
      threadId: id,
      author: w3,
      body: "Wired @effect/ui-kit Select popover with Arrow/Enter/Escape and checked 390/760/1440px."
    })
    await sleep(1800)
    await mcp("blank_task_complete", {
      threadId: id,
      actor: w3,
      receipt: {
        commit: "cefc602",
        command: "npm test && npm run build:client",
        passed: true,
        summary: "Keyboard nav & responsive checks pass with 0 console errors."
      }
    })
    console.log("[worker-3] completed channel selector")
  }

  const runWorker2 = async () => {
    await sleep(900)
    const claimed = await mcp("blank_task_claim", {
      actor: w2,
      channelPrefix: "sprint/api",
      label: { key: "gate", value: "product" }
    })
    if (!claimed.thread) return
    const id = claimed.thread.id
    console.log("[worker-2] claimed cache TTL decision")
    await sleep(1400)
    await mcp("blank_reply", {
      threadId: id,
      author: w2,
      body: "Measured p95 origin latency at 140ms under peak search load. Ready to apply TTL once you pick."
    })
    await sleep(1000)
    const asked = await mcp("blank_task_ask_human", {
      threadId: id,
      actor: w2,
      question: "Keep edge cache TTL at 60s with stale-while-revalidate, or bump to 5m with write invalidation?"
    })
    console.log(`[worker-2] NEEDS YOU (seq #${asked.event.seq}) — waiting for operator answer in browser!`)

    if (AUTO_ANSWER) {
      await sleep(2400)
      await fetch(`${BASE}/api/threads/${id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body: "Keep 60s with stale-while-revalidate; skip write invalidation for now.",
          author: { name: "operator", via: "operator", kind: "human" }
        })
      })
    }

    let cursor = asked.event.seq
    for (;;) {
      const waited = await mcp("blank_wait", {
        afterSeq: cursor,
        threadId: id,
        waitSeconds: 20
      })
      for (const ev of waited.events ?? []) {
        cursor = Math.max(cursor, ev.seq)
        if (ev.type === "task.unblocked") {
          const detail = await mcp("blank_read", { threadId: id })
          const answer = detail.messages.at(-1)?.body ?? ""
          console.log(`[worker-2] unblocked by operator: "${answer}"`)
          await sleep(1200)
          await mcp("blank_task_complete", {
            threadId: id,
            actor: w2,
            receipt: {
              commit: "9e4b11f",
              command: "npm test",
              passed: true,
              summary: `Applied decision (${answer.slice(0, 64)}). Cache headers verified.`
            }
          })
          console.log("[worker-2] completed cache TTL decision")
          return
        }
      }
    }
  }

  const runReviewer = async () => {
    for (;;) {
      await sleep(500)
      const claimed = await mcp("blank_task_claim", {
        actor: reviewer,
        label: { key: "role", value: "review" }
      })
      if (!claimed.thread) continue
      const id = claimed.thread.id
      console.log(`[reviewer] claimed unlocked review ${id}`)
      await sleep(1800)
      await mcp("blank_reply", {
        threadId: id,
        author: reviewer,
        body: "Reviewed commit 656cca3: atomic SQLite increment, Retry-After header verified, no race conditions."
      })
      await sleep(1400)
      await mcp("blank_task_complete", {
        threadId: id,
        actor: reviewer,
        receipt: {
          commit: "656cca3",
          command: "npm run typecheck && npm test",
          passed: true,
          summary: "Approved; zero findings."
        }
      })
      console.log("[reviewer] completed review")
      return
    }
  }

  const runDeployer = async () => {
    for (;;) {
      await sleep(550)
      const claimed = await mcp("blank_task_claim", {
        actor: deployer,
        label: { key: "role", value: "deploy" }
      })
      if (!claimed.thread) continue
      const id = claimed.thread.id
      console.log(`[deployer] claimed unlocked deploy ${id}`)
      await sleep(1500)
      await mcp("blank_reply", {
        threadId: id,
        author: deployer,
        body: "Deployed Worker + Durable Object; /health 200 and /llms.txt verified."
      })
      await sleep(1300)
      await mcp("blank_task_complete", {
        threadId: id,
        actor: deployer,
        receipt: {
          commit: "5dfb57b",
          command: "bash proof/gate.sh",
          passed: true,
          summary: "All checks green; board drained cleanly."
        }
      })
      console.log("[deployer] completed deploy -> all tasks done with verified receipts!")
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

  const finalSnap = await mcp("blank_snapshot", {})
  const done = finalSnap.threads.filter((t) => t.state === "done").length
  console.log(`[blank] swarm finished cleanly · seq #${finalSnap.seq} · ${done} tasks done`)
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
