import { type AttentionItem, literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { answeredHowOf, CLEARED_KEPT, type Cleared, doneHowOf, withCleared } from "./cleared.ts"

const entry = (id: string, at = 1): Cleared => ({
  id,
  title: literal(id),
  how: "answered",
  at,
  href: "/",
})

const item = (more: Partial<AttentionItem>): AttentionItem =>
  ({ tier: "expiring", done: null, ...more }) as AttentionItem

describe("withCleared", () => {
  it("puts the newest first and keeps five", () => {
    const list = ["a", "b", "c", "d", "e", "f"].reduce<ReadonlyArray<Cleared>>(
      (before, id) => withCleared(before, entry(id)),
      [],
    )
    expect(list.map((one) => one.id)).toEqual(["f", "e", "d", "c", "b"])
    expect(list).toHaveLength(CLEARED_KEPT)
  })

  it("keeps a thing once, at its latest", () => {
    const list = withCleared(
      withCleared([entry("a", 1), entry("b", 2)], entry("b", 3)),
      entry("a", 4),
    )
    expect(list.map((one) => [one.id, one.at])).toEqual([
      ["a", 4],
      ["b", 3],
    ])
  })
})

describe("what I did", () => {
  it("tells an answer by its place, and a done by its kind", () => {
    expect(answeredHowOf(item({ tier: "approve" }))).toBe("started")
    expect(answeredHowOf(item({ tier: "broken" }))).toBe("resumed")
    expect(answeredHowOf(item({ tier: "review" }))).toBe("replied")
    expect(answeredHowOf(item({ tier: "blocking" }))).toBe("answered")
    expect(doneHowOf(item({ done: "dismiss" }))).toBe("dismissed")
    expect(doneHowOf(item({ done: "read" }))).toBe("read")
    expect(doneHowOf(item({ done: "hide" }))).toBe("hidden")
    expect(doneHowOf(item({ done: null }))).toBeNull()
  })
})
