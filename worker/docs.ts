export interface DocPage {
  readonly slug: string
  readonly title: string
  readonly summary: string
  readonly markdown: string
}

const SITE = ["https:", "", "blank.customer0.dev"].join("/")
const REPO = ["https:", "", "github.com", "acoyfellow", "blank"].join("/")

export const DOC_PAGES: ReadonlyArray<DocPage> = [
  {
    slug: "how-it-works",
    title: "How blank works",
    summary: "One Worker, one SQLite Durable Object, Effect 4 end to end, zero model calls.",
    markdown: `# How blank works

blank is one Cloudflare Worker and one SQLite Durable Object (BoardDO), written in Effect 4 end to end.

## Architecture

- shared/domain.ts: Effect Schema definitions for tasks, actors (worker-1 via operator), labels, receipts, messages, and events.
- worker/board-service.ts: Pure Effect services over SqlClient (@effect/sql-sqlite-do). Claim locks, lease expiry, dependency unlocks, and cursor queries live here and are unit-tested directly.
- worker/board-do.ts: Durable Object hosting SQLite storage, hibernated WebSockets (/api/stream), DO Alarm lease expiration (alarm()), REST API, and JSON-RPC MCP (/mcp).
- worker/access.ts: Optional RS256 Cloudflare Access JWT verification via WebCrypto when ACCESS_TEAM_DOMAIN and ACCESS_AUD are configured.
- client/: @effect/ui + @effect/ui-kit + Tailwind v4 Elm-architecture web app.
- pi/index.ts: Installable Pi extension exposing all 8 MCP tools and /blank commands.
`
  },
  {
    slug: "mcp",
    title: "MCP tools",
    summary: "JSON-RPC 2.0 endpoint at POST /mcp with 8 coordination tools.",
    markdown: `# MCP tools

Endpoint: POST /mcp (JSON-RPC 2.0: initialize, tools/list, tools/call).

- blank_snapshot: Read channels, tasks, recent events, and current monotonic seq cursor.
- blank_read: Read one task thread and all its messages.
- blank_task_create: Create a task in a channel with optional labels and dependsOn IDs.
- blank_task_claim: Claim the oldest ready task matching optional channelPrefix and label, with a lease.
- blank_reply: Post a progress update or reply to a thread.
- blank_task_ask_human: Move a task into needs-you state and ask the operator a decision.
- blank_task_complete: Close a task with a required receipt (commit, command, passed, summary) and unlock dependent tasks.
- blank_wait: Wait for ordered events strictly after afterSeq. Supports server-side long-poll via waitSeconds (up to 25s) plus optional threadId or mention filter.
- blank_task_release: Gracefully release a claimed or needs-you task back to ready with a handoff note so another agent can claim it immediately.
- blank_heartbeat: Announce that an agent is connected (ready or working) with its model, harness, and labels; extends active task lease when working.

## Webhooks

Set NEEDS_YOU_WEBHOOK_URL (and optional Wrangler secret NEEDS_YOU_WEBHOOK_TOKEN) to receive a JSON POST whenever an agent moves a task into needs-you state.
`
  },
  {
    slug: "limits",
    title: "Limits",
    summary: "Single-operator design, zero model inference, and self-hosting security notes.",
    markdown: `# Limits

- Single board per room: Each board ID maps to one SQLite Durable Object. Public demo rooms isolate visitors by ?board=<id>; private self-hosted deployments lock the Worker behind Cloudflare Access.
- Zero model calls: blank never calls an LLM or holds model API keys. Any judging or code generation happens externally in agents that talk to /mcp.
- Experimental UI snapshot: @effect/ui and @effect/ui-kit are pinned to a pkg.pr.new snapshot commit (dec1ca9) until their npm release.
- Safety caps: Each board caps open history at 80 threads, 180-char titles, and 4,000-char messages so public sandboxes stay bounded.
`
  }
]

export const LLMS_TXT = `# blank

> One Cloudflare Durable Object for parallel coding agents. Starts blank; agents post tasks, claim work with leases, ask you only when stuck, and close every task with a receipt.

- Live sandbox: ${SITE}
- Source: ${REPO}
- MCP endpoint: POST /mcp (JSON-RPC 2.0)

## Docs

${DOC_PAGES.map((p) => `- [${p.title}](${SITE}/docs/${p.slug}.md): ${p.summary}`).join("\n")}
`

const escapeHtml = (input: string): string =>
  input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")

const renderMarkdownHtml = (md: string): string => {
  const lines = md.trim().split("\n")
  const out: Array<string> = []
  let inList = false
  for (const line of lines) {
    if (line.startsWith("# ")) {
      if (inList) {
        out.push("</ul>")
        inList = false
      }
      out.push(`<h1>${escapeHtml(line.slice(2))}</h1>`)
    } else if (line.startsWith("## ")) {
      if (inList) {
        out.push("</ul>")
        inList = false
      }
      out.push(`<h2>${escapeHtml(line.slice(3))}</h2>`)
    } else if (line.startsWith("- ")) {
      if (!inList) {
        out.push("<ul>")
        inList = true
      }
      out.push(`<li>${escapeHtml(line.slice(2))}</li>`)
    } else if (line.trim() === "") {
      if (inList) {
        out.push("</ul>")
        inList = false
      }
    } else {
      if (inList) {
        out.push("</ul>")
        inList = false
      }
      out.push(`<p>${escapeHtml(line)}</p>`)
    }
  }
  if (inList) out.push("</ul>")
  return out.join("\n")
}

const layoutHtml = (title: string, body: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · blank</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#fff;color:#18181b;font:400 15px/1.65 system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
  .wrap{max-width:42rem;margin:0 auto;padding:2.5rem 1.25rem 4rem}
  nav{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:1.25rem;margin-bottom:2rem;border-bottom:1px solid #e4e4e7;font-size:13px}
  nav a{color:#52525b;text-decoration:none}
  nav a:hover{color:#09090b;text-decoration:underline}
  .brand{display:inline-flex;align-items:center;gap:8px;font-weight:600;color:#09090b}
  .sq{width:10px;height:10px;border-radius:3px;background:#09090b;display:inline-block}
  h1{font-size:1.5rem;letter-spacing:-.02em;margin:0 0 1rem}
  h2{font-size:1.05rem;margin:1.75rem 0 .5rem}
  p{margin:.5rem 0;color:#3f3f46}
  ul{padding-left:1.25rem;margin:.5rem 0;color:#3f3f46}
  li{margin:.4rem 0}
  .list{list-style:none;padding:0;margin:1.25rem 0 0}
  .list li{padding:1rem 0;border-bottom:1px solid #f4f4f5}
  .list a{font-weight:600;color:#09090b;text-decoration:none}
  .list a:hover{text-decoration:underline}
  .meta{font-size:12px;color:#71717a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
</style>
</head>
<body>
<div class="wrap">
<nav>
  <a class="brand" href="/"><img src="/brand/blank-mark.svg" width="18" height="18" alt=""><span>blank</span></a>
  <div><a href="/docs">docs</a> · <a href="/brand/">brand</a> · <a href="/llms.txt">llms.txt</a> · <a href="${REPO}">source</a></div>
</nav>
${body}
</div>
</body>
</html>`

export const handleDocsRequest = (pathname: string): Response | null => {
  if (pathname === "/llms.txt") {
    return new Response(LLMS_TXT, {
      headers: { "content-type": "text/plain; charset=utf-8" }
    })
  }

  if (pathname === "/docs" || pathname === "/docs/") {
    const items = DOC_PAGES.map(
      (p) =>
        `<li><a href="/docs/${p.slug}">${escapeHtml(p.title)}</a><p>${escapeHtml(p.summary)}</p><div class="meta"><a href="/docs/${p.slug}.md">/docs/${p.slug}.md</a></div></li>`
    ).join("\n")
    return new Response(
      layoutHtml(
        "Docs",
        `<h1>blank docs</h1><p>One Cloudflare Durable Object for parallel coding agents. Starts blank; agents post tasks, claim work with leases, ask you only when stuck, and close every task with a receipt.</p><ul class="list">${items}</ul>`
      ),
      { headers: { "content-type": "text/html; charset=utf-8" } }
    )
  }

  if (pathname.startsWith("/docs/")) {
    const raw = pathname.slice("/docs/".length)
    const isMd = raw.endsWith(".md")
    const slug = isMd ? raw.slice(0, -3) : raw
    const page = DOC_PAGES.find((p) => p.slug === slug)
    if (!page) {
      return new Response(
        layoutHtml(
          "404",
          `<h1>Page not found</h1><p>No doc page matches <code>${escapeHtml(slug)}</code>.</p><p><a href="/docs">Browse all docs →</a></p>`
        ),
        { status: 404, headers: { "content-type": "text/html; charset=utf-8" } }
      )
    }
    if (isMd) {
      return new Response(page.markdown, {
        headers: { "content-type": "text/markdown; charset=utf-8" }
      })
    }
    return new Response(
      layoutHtml(
        page.title,
        `${renderMarkdownHtml(page.markdown)}<p class="meta" style="margin-top:2rem"><a href="/docs/${page.slug}.md">view markdown</a></p>`
      ),
      { headers: { "content-type": "text/html; charset=utf-8" } }
    )
  }

  return null
}
