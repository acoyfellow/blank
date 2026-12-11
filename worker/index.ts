import { Effect } from "effect"
import { verifyAccessJwt } from "./access"
import { BoardDO } from "./board-do"
import { handleDocsRequest } from "./docs"
import { bearerToken, parseKey } from "./keys"

export { BoardDO }

export interface Env {
  readonly BOARDS: DurableObjectNamespace<BoardDO>
  readonly ASSETS: Fetcher
  readonly ACCESS_TEAM_DOMAIN?: string
  readonly ACCESS_AUD?: string
  readonly BLANK_AUTOSEED?: string
  readonly NEEDS_YOU_WEBHOOK_URL?: string
  readonly NEEDS_YOU_WEBHOOK_TOKEN?: string
}

const VALID_BOARD_RE = /^[a-zA-Z0-9_-]{1,48}$/

const resolveBoardId = (url: URL): string => {
  const raw = url.searchParams.get("board")?.trim() ?? ""
  return VALID_BOARD_RE.test(raw) ? raw : "default"
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "blank" })
    }

    if (url.pathname === "/brand") {
      return Response.redirect(new URL("/brand/", url.origin).toString(), 308)
    }

    const docsResponse = handleDocsRequest(url.pathname)
    if (docsResponse) {
      return docsResponse
    }

    const presentedKey = parseKey(bearerToken(request) ?? url.searchParams.get("key") ?? "")
    let verifiedEmail: string | null = null
    if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD && presentedKey === null) {
      const authResult = await Effect.runPromise(
        verifyAccessJwt(request, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD).pipe(
          Effect.map((email) => ({ ok: true as const, email })),
          Effect.catch((error) =>
            Effect.succeed({ ok: false as const, message: error.message })
          )
        )
      )
      if (!authResult.ok) {
        return Response.json(
          { error: "unauthorized", detail: authResult.message },
          { status: 401 }
        )
      }
      verifiedEmail = authResult.email
    }

    if (url.pathname.startsWith("/api/") || url.pathname === "/mcp") {
      const boardName = resolveBoardId(url)
      const id = env.BOARDS.idFromName(boardName)
      const stub = env.BOARDS.get(id)
      const headers = new Headers(request.headers)
      headers.delete("x-blank-user")
      headers.delete("x-blank-operator")
      headers.set("x-blank-board", boardName)
      if (verifiedEmail) {
        headers.set("x-blank-user", verifiedEmail)
        headers.set("x-blank-operator", "access")
      }
      const forwarded = new Request(request, { headers })
      return stub.fetch(forwarded)
    }

    return env.ASSETS.fetch(request)
  }
}
