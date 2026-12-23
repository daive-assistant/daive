import { describe, expect, it } from "@effect/vitest"
import { codeOf, reasonOfError } from "./errors.ts"

describe("what Slack's error says", () => {
  it.each([
    ["invalid_auth", "refused"],
    ["token_revoked", "refused"],
    ["token_expired", "refused"],
    ["account_inactive", "refused"],
    ["missing_scope", "forbidden"],
    ["not_allowed_token_type", "forbidden"],
    ["channel_not_found", "missing"],
    ["thread_not_found", "missing"],
    ["user_not_found", "missing"],
    ["ratelimited", "limited"],
    ["rate_limited", "limited"],
    ["internal_error", "unreachable"],
    ["fatal_error", "unreachable"],
    ["service_unavailable", "unreachable"],
    ["request_timeout", "unreachable"],
    ["something_new", "failed"],
    ["toString", "failed"],
    ["", "failed"],
  ])("%s is %s", (code, reason) => {
    expect(reasonOfError(code)).toBe(reason)
  })

  it("keeps a code, never a sentence", () => {
    expect(codeOf("missing_scope")).toBe("missing_scope")
    expect(codeOf("The token xoxp-1 is wrong")).toBeNull()
    expect(codeOf(undefined)).toBeNull()
  })
})
