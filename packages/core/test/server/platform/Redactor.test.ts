import { assert, describe, it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import {
  REDACTED_MARK,
  Redactor,
  scrubPatterns,
  scrubWith,
} from "../../../src/server/platform/index.ts"

describe("scrubWith", () => {
  it("replaces every known value, the longest first", () => {
    assert.strictEqual(
      scrubWith(["token-1234", "token-12345678"], "a token-12345678 and token-1234"),
      `a ${REDACTED_MARK} and ${REDACTED_MARK}`,
    )
  })

  it("leaves values too short to be told from words", () => {
    assert.strictEqual(scrubWith(["abc"], "abc abc"), "abc abc")
  })
})

describe("scrubPatterns", () => {
  it("hides a URL's userinfo, keeping the host", () => {
    assert.strictEqual(
      scrubPatterns("fetch https://oauth2:abc123@forge.example.com/api failed"),
      `fetch https://${REDACTED_MARK}@forge.example.com/api failed`,
    )
  })

  it("hides what follows Authorization and Bearer", () => {
    assert.strictEqual(
      scrubPatterns("Authorization: Bearer xyz.789"),
      `Authorization: ${REDACTED_MARK}`,
    )
    assert.strictEqual(scrubPatterns("sent bearer abc.def"), `sent bearer ${REDACTED_MARK}`)
  })

  it("leaves the name of a secret, which is what a request says in its place", () => {
    for (const text of [
      '{"authorization":"Bearer {{ACME_TOKEN}}"}',
      "Authorization: Bearer {{ACME_TOKEN}}",
      "Authorization: Basic me:{{ACME_TOKEN}}",
    ]) {
      assert.strictEqual(scrubPatterns(text), text)
    }
  })

  it("hides the known token prefixes up to a space or a quote", () => {
    assert.strictEqual(
      scrubPatterns(`token "glpat-AbC_123" and lin_api_42 and sk-ant-x1 then ghp_y2`),
      `token "${REDACTED_MARK}" and ${REDACTED_MARK} and ${REDACTED_MARK} then ${REDACTED_MARK}`,
    )
  })

  it("leaves ordinary text alone", () => {
    const text = "the run of team/api!42 failed at https://forge.example.com/team/api"
    assert.strictEqual(scrubPatterns(text), text)
  })
})

describe("Redactor", () => {
  it.effect("scrubs what was added, until every holder removed it", () =>
    Effect.gen(function* () {
      const redactor = yield* Redactor
      const secret = Redacted.make("glpat-0123456789")
      yield* redactor.add(secret)
      yield* redactor.add(secret)
      assert.strictEqual(
        yield* redactor.scrub("401 for glpat-0123456789"),
        `401 for ${REDACTED_MARK}`,
      )
      yield* redactor.remove(secret)
      assert.strictEqual(yield* redactor.scrub("glpat-0123456789"), REDACTED_MARK)
      yield* redactor.remove(secret)
      assert.strictEqual(yield* redactor.scrub("glpat-0123456789"), "glpat-0123456789")
    }).pipe(Effect.provide(Redactor.layer)),
  )
})
