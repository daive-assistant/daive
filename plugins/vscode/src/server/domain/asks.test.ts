import { describe, expect, it } from "vitest"
import { heldFolderOf, mentionOf, sessionsIn, takerOf } from "./asks.ts"

describe("what a window asks", () => {
  it("writes a mention from the folder, with its lines", () => {
    expect(mentionOf("/r/api", "/r/api/src/webhooks.ts", 41, 46, null)).toBe(
      "@src/webhooks.ts#41-46 ",
    )
    expect(mentionOf("/r/api/", "src/webhooks.ts", 42, 42, null)).toBe("@src/webhooks.ts#42 ")
    expect(mentionOf("/r/api", "/r/api/src/webhooks.ts", 41, 43, 4)).toBe(
      "@src/webhooks.ts#41-43 (turn 4) ",
    )
  })

  it("refuses a file outside the folder, a control character, and lines that are none", () => {
    expect(mentionOf("/r/api", "/r/other/a.ts", 1, 1, null)).toBeNull()
    expect(mentionOf("/r/api", "/r/api-two/a.ts", 1, 1, null)).toBeNull()
    expect(mentionOf("/r/api", "/r/api/../x.ts", 1, 1, null)).toBeNull()
    expect(mentionOf("/r/api", "/r/api/a\n.ts", 1, 1, null)).toBeNull()
    expect(mentionOf("/r/api", "/r/api/a.ts", 0, 1, null)).toBeNull()
    expect(mentionOf("/r/api", "/r/api/a.ts", 5, 4, null)).toBeNull()
  })

  it("is welcome in a folder this Daive holds, or under one", () => {
    const held = ["/r/api", "/w/api-feat"]
    expect(heldFolderOf(["/x", "/r/api/src"], held)).toBe("/r/api/src")
    expect(heldFolderOf(["/w/api-feat"], held)).toBe("/w/api-feat")
    expect(heldFolderOf(["/r", "/r/api-two"], held)).toBeNull()
  })

  it("knows the sessions of its folder, the latest first, four at most", () => {
    const sessions = [1, 2, 3, 4, 5].map((n) => ({ id: `s${n}`, cwd: "/r/api", updatedAt: n }))
    expect(sessionsIn("/r/api", [...sessions, { id: "x", cwd: "/r/other", updatedAt: 9 }])).toEqual(
      ["s5", "s4", "s3", "s2"],
    )
    expect(sessionsIn("/r/api/src", [{ id: "a", cwd: "/r/api", updatedAt: 1 }])).toEqual(["a"])
  })

  it("is taken by the page focused last while it listens, else the latest that listens", () => {
    const page = (client: string, open: number, focusedAt: number | null, openedAt: number) => ({
      client,
      open,
      focusedAt,
      openedAt,
    })
    expect(takerOf([page("a", 1, 1, 1), page("b", 1, 2, 2)])).toBe("b")
    expect(takerOf([page("a", 1, 3, 1), page("b", 1, 2, 2)])).toBe("a")
    expect(takerOf([page("a", 1, 1, 1), page("b", 0, 2, 2)])).toBe("a")
    expect(takerOf([page("a", 1, null, 1), page("b", 1, null, 2)])).toBe("b")
    expect(takerOf([page("a", 0, 5, 1)])).toBeNull()
  })
})
