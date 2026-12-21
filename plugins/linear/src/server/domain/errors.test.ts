import { describe, expect, it } from "@effect/vitest"
import { codeOfErrors, reasonOfErrors } from "./errors.ts"

const coded = (code: string, message = "Something went wrong") => ({
  message,
  extensions: { code },
})

describe("reasonOfErrors", () => {
  it("reads Linear's codes", () => {
    expect(reasonOfErrors([coded("RATELIMITED")])).toBe("limited")
    expect(reasonOfErrors([coded("AUTHENTICATION_ERROR")])).toBe("refused")
    expect(reasonOfErrors([coded("FORBIDDEN")])).toBe("forbidden")
    expect(reasonOfErrors([coded("ENTITY_NOT_FOUND")])).toBe("missing")
  })

  it("takes a message that says not found as missing, whatever its code", () => {
    expect(reasonOfErrors([{ message: "Entity not found: Issue" }])).toBe("missing")
    expect(reasonOfErrors([coded("INVALID_INPUT", "Issue not found")])).toBe("missing")
  })

  it("says failed for anything else, and for nothing", () => {
    expect(reasonOfErrors([coded("INVALID_INPUT")])).toBe("failed")
    expect(reasonOfErrors([{ message: "boom" }])).toBe("failed")
    expect(reasonOfErrors([])).toBe("failed")
  })

  it("names the code, never the message", () => {
    expect(codeOfErrors([{ message: "ENG-7 secret" }, coded("FORBIDDEN", "ENG-7")])).toBe(
      "FORBIDDEN",
    )
    expect(codeOfErrors([{ message: "x" }])).toBeNull()
  })
})
