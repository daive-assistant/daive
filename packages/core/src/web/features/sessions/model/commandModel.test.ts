import { describe, expect, it } from "vitest"
import { commandQueryOf, enterOf, rankCompletions } from "./commandModel.ts"

const item = (title: string, description: string | null = null, sends = true) => ({
  title,
  description,
  sends,
})

describe("the / list of the composer", () => {
  it("opens only while the whole message is / and one word", () => {
    expect(commandQueryOf("/")).toBe("")
    expect(commandQueryOf("/rev")).toBe("rev")
    expect(commandQueryOf("/review-pr 42")).toBeNull()
    expect(commandQueryOf("hello /rev")).toBeNull()
    expect(commandQueryOf("/a\n")).toBeNull()
  })

  it("ranks by name prefix, then name contains, then description, by name within each", () => {
    const items = [
      item("/deploy", "Ships the review app."),
      item("/pr-review"),
      item("/review-pr"),
      item("/review"),
      item("/standup"),
    ]
    expect(rankCompletions(items, "REV").map((one) => one.title)).toEqual([
      "/review",
      "/review-pr",
      "/pr-review",
      "/deploy",
    ])
    expect(rankCompletions(items, "").map((one) => one.title)).toEqual([
      "/deploy",
      "/pr-review",
      "/review",
      "/review-pr",
      "/standup",
    ])
  })

  it("sends a command that takes nothing once fully typed, else completes", () => {
    expect(enterOf("/standup", item("/standup"))).toBe("send")
    expect(enterOf("/stand", item("/standup"))).toBe("complete")
    expect(enterOf("/review-pr", item("/review-pr", null, false))).toBe("complete")
    expect(enterOf("/x", undefined)).toBe("none")
  })
})
