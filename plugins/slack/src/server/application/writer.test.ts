import { SecretRefused } from "@daive/sdk/contracts"
import { RemoteError } from "@daive/sdk/server"
import { describe, expect, it } from "vitest"
import { isUnanswered } from "./writer.ts"

const secret = (refusal: SecretRefused) =>
  new RemoteError({ reason: "secret", status: null, code: null, refusal })

describe("isUnanswered", () => {
  it("is true when the vault was cut once the reply had left: it may be in the thread", () => {
    expect(
      isUnanswered(secret(new SecretRefused({ code: "network", detail: "cut", left: true }))),
    ).toBe(true)
  })

  it("is false when the vault sent nothing", () => {
    expect(isUnanswered(secret(new SecretRefused({ code: "locked" })))).toBe(false)
  })
})
