import { AsyncResult } from "effect/reactivity"
import { describe, expect, it } from "vitest"
import { copyIsKept } from "./copy.ts"

const none = AsyncResult.success(new Map<string, unknown>())
const some = AsyncResult.success(new Map<string, unknown>([["review", {}]]))

describe("copyIsKept", () => {
  it("waits for the first step of a run under way: its copy is written just before", () => {
    for (const status of ["queued", "preparing", "running", "waiting"] as const) {
      expect(copyIsKept(status, none)).toBe(false)
      expect(copyIsKept(status, some)).toBe(true)
    }
    expect(copyIsKept(null, none)).toBe(false)
  })

  it("asks for the copy of a run that stopped, with or without a step", () => {
    for (const status of ["succeeded", "failed", "cancelled", "interrupted"] as const) {
      expect(copyIsKept(status, none)).toBe(true)
    }
  })

  it("asks when the steps cannot be read, rather than wait for them", () => {
    expect(copyIsKept("running", AsyncResult.fail("gone"))).toBe(true)
  })
})
