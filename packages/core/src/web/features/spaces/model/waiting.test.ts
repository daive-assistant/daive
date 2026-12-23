import type { AttentionItem, SpaceSummary } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { nextWaiting, waitingIn } from "./waiting.ts"

const item = (id: string, source: AttentionItem["source"]) => ({ id, source }) as AttentionItem
const summary = (buddy: string | null, runs: ReadonlyArray<string>) =>
  ({ space: { buddy }, runs }) as unknown as SpaceSummary

const lookup = {
  runOfSession: (session: string) => (session === "step-session" ? "step" : null),
  parentOf: (run: string) => (run === "step" ? "root" : null),
}

describe("what waits in a space", () => {
  const request = item("a", { _tag: "Request", session: "step-session", request: "q" } as never)
  const buddy = item("b", { _tag: "Request", session: "buddy", request: "q" } as never)
  const other = item("c", { _tag: "Run", id: "elsewhere" } as never)

  it("is said on the run at the root, and on Buddy", () => {
    const waiting = waitingIn(summary("buddy", ["root"]), [request, buddy, other], lookup)
    expect(waiting.map(({ item: { id }, place }) => [id, place])).toEqual([
      ["a", { _tag: "Run", id: "root", session: "step-session" }],
      ["b", { _tag: "Buddy" }],
    ])
  })

  it("leaves out what is of no space", () => {
    expect(waitingIn(summary(null, []), [request, buddy, other], lookup)).toEqual([])
  })
})

describe("nextWaiting", () => {
  const place = { _tag: "Buddy" } as const
  const one = (id: string) => ({ item: item(id, {} as never), place })
  const spaces = [
    { id: "s1", waiting: [one("a")] },
    { id: "s2", waiting: [one("b"), one("c")] },
  ]

  it("starts in the space shown, goes on in the others, then round again", () => {
    expect(nextWaiting(spaces, "s2", null)?.waiting.item.id).toBe("b")
    expect(nextWaiting(spaces, "s2", "b")?.waiting.item.id).toBe("c")
    expect(nextWaiting(spaces, "s2", "c")).toMatchObject({ space: "s1" })
    expect(nextWaiting(spaces, "s1", "c")?.waiting.item.id).toBe("a")
  })

  it("is nothing when nothing waits", () => {
    expect(nextWaiting([{ id: "s1", waiting: [] }], "s1", null)).toBeNull()
  })
})
