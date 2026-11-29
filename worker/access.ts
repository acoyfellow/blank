import { Data, Effect, Schema } from "effect"

export class AccessAuthError extends Data.TaggedError("AccessAuthError")<{
  readonly message: string
}> {}

const Jwk = Schema.Struct({
  kid: Schema.String,
  kty: Schema.String,
  alg: Schema.optional(Schema.String),
  n: Schema.optional(Schema.String),
  e: Schema.optional(Schema.String)
})

const JwksResponse = Schema.Struct({
  keys: Schema.Array(Jwk)
})

const JwtHeader = Schema.Struct({
  kid: Schema.String,
  alg: Schema.String
})

const JwtPayload = Schema.Struct({
  aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  exp: Schema.Number,
  email: Schema.optional(Schema.String),
  sub: Schema.optional(Schema.String)
})

const decodeJwks = Schema.decodeUnknownSync(JwksResponse)
const decodeHeader = Schema.decodeUnknownSync(Schema.fromJsonString(JwtHeader))
const decodePayload = Schema.decodeUnknownSync(Schema.fromJsonString(JwtPayload))

const b64UrlToBytes = (input: string): Uint8Array<ArrayBuffer> => {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/")
  const padLen = (4 - (padded.length % 4)) % 4
  const raw = atob(padded + "=".repeat(padLen))
  const buffer = new ArrayBuffer(raw.length)
  const out = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i)
  }
  return out
}

const b64UrlToText = (input: string): string =>
  new TextDecoder().decode(b64UrlToBytes(input))

let cachedKeys: { readonly domain: string; readonly at: number; readonly keys: ReadonlyArray<typeof Jwk.Type> } | null = null

const fetchKeys = (teamDomain: string) =>
  Effect.tryPromise({
    try: async () => {
      const now = Date.now()
      if (cachedKeys && cachedKeys.domain === teamDomain && now - cachedKeys.at < 5 * 60 * 1000) {
        return cachedKeys.keys
      }
      const clean = teamDomain.replace(/\/$/, "")
      const res = await fetch(`${clean}/cdn-cgi/access/certs`)
      if (!res.ok) throw new Error(`jwks fetch failed: ${res.status}`)
      const parsed = decodeJwks(await res.json())
      cachedKeys = { domain: teamDomain, at: now, keys: parsed.keys }
      return parsed.keys
    },
    catch: (error) =>
      new AccessAuthError({
        message: error instanceof Error ? error.message : String(error)
      })
  })

const extractToken = (request: Request): string | null => {
  const header = request.headers.get("cf-access-jwt-assertion")
  if (header && header.trim().length > 0) return header.trim()
  const auth = request.headers.get("authorization")
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim()
    if (token.length > 0) return token
  }
  const cookie = request.headers.get("cookie") ?? ""
  const match = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)
  return match?.[1] ?? null
}

export const verifyAccessJwt = (
  request: Request,
  teamDomain: string,
  expectedAud: string
) =>
  Effect.gen(function* () {
    const token = extractToken(request)
    if (!token) {
      return yield* new AccessAuthError({ message: "missing Access JWT" })
    }
    const parts = token.split(".")
    if (parts.length !== 3) {
      return yield* new AccessAuthError({ message: "malformed JWT" })
    }
    const headPart = parts[0] ?? ""
    const payloadPart = parts[1] ?? ""
    const sigPart = parts[2] ?? ""

    const header = yield* Effect.try({
      try: () => decodeHeader(b64UrlToText(headPart)),
      catch: () => new AccessAuthError({ message: "invalid JWT header" })
    })
    const payload = yield* Effect.try({
      try: () => decodePayload(b64UrlToText(payloadPart)),
      catch: () => new AccessAuthError({ message: "invalid JWT payload" })
    })

    const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
    if (!audList.includes(expectedAud)) {
      return yield* new AccessAuthError({ message: "JWT audience mismatch" })
    }
    if (payload.exp * 1000 <= Date.now()) {
      return yield* new AccessAuthError({ message: "JWT expired" })
    }

    const keys = yield* fetchKeys(teamDomain)
    const jwk = keys.find((k) => k.kid === header.kid)
    if (!jwk || !jwk.n || !jwk.e) {
      return yield* new AccessAuthError({ message: "signing key not found" })
    }
    const jwkN = jwk.n
    const jwkE = jwk.e

    const verified = yield* Effect.tryPromise({
      try: async () => {
        const keyData: JsonWebKey = {
          kty: jwk.kty,
          n: jwkN,
          e: jwkE,
          alg: "RS256",
          ext: true
        }
        const key = await crypto.subtle.importKey(
          "jwk",
          keyData,
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          false,
          ["verify"]
        )
        const encoded = new TextEncoder().encode(`${headPart}.${payloadPart}`)
        const sig = b64UrlToBytes(sigPart)
        return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, encoded)
      },
      catch: () => new AccessAuthError({ message: "signature verification error" })
    })

    if (!verified) {
      return yield* new AccessAuthError({ message: "invalid JWT signature" })
    }

    return payload.email ?? payload.sub ?? "operator"
  })
