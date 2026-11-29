import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { AccessAuthError, verifyAccessJwt } from "../worker/access"

describe("worker/access", () => {
  it.effect("rejects requests without cf-access-jwt-assertion header", () =>
    Effect.gen(function* () {
      const req = new Request("https://blank.example/api/snapshot")
      const err = yield* verifyAccessJwt(
        req,
        "https://team.example",
        "aud-test-123"
      ).pipe(Effect.flip)
      expect(err).toBeInstanceOf(AccessAuthError)
      expect(err.message).toContain("missing")
    })
  )

  it.effect("rejects malformed JWTs before fetching JWKS", () =>
    Effect.gen(function* () {
      const req = new Request("https://blank.example/api/snapshot", {
        headers: { "cf-access-jwt-assertion": "not-a-valid-jwt" }
      })
      const err = yield* verifyAccessJwt(
        req,
        "https://team.example",
        "aud-test-123"
      ).pipe(Effect.flip)
      expect(err).toBeInstanceOf(AccessAuthError)
      expect(err.message).toContain("malformed")
    })
  )
})
