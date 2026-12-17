import { describe, expect, it } from "@effect/vitest"
import { writeSummaryOf } from "./check.ts"

const keyOf = (text: ReturnType<typeof writeSummaryOf>) =>
  text !== null && "key" in text ? text.key : null

describe("what the connection test says of writing", () => {
  it("says a read-only token, and with writes on whether a review can be posted", () => {
    const of = (readOnly: boolean | null, allowWrites: boolean) =>
      keyOf(writeSummaryOf({ user: "@camille", readOnly, allowWrites }))
    expect(of(true, false)).toBe("gitlab.check.readOnly")
    expect(of(false, false)).toBeNull()
    expect(of(null, false)).toBeNull()
    expect(of(true, true)).toBe("gitlab.check.readOnlyWrites")
    expect(of(false, true)).toBe("gitlab.check.canWrite")
    expect(of(null, true)).toBeNull()
  })
})
