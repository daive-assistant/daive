import type { Text } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { recipientOf, reviewGroupsOf, sendEach } from "./runReviewModel.ts"

const session = (
  id: string,
  cwd: string,
  options: { worktree?: string; workspace?: string | null } = {},
) => ({
  id,
  cwd,
  workspace: options.workspace === undefined ? "api" : options.workspace,
  worktree:
    options.worktree === undefined
      ? null
      : { path: options.worktree, branch: `daive/${id}`, owned: true },
})

describe("reviewGroupsOf", () => {
  it("groups the sessions of one folder, the last one opened getting the notes", () => {
    const a = session("a", "/repo", { worktree: "/wt/one" })
    const b = session("b", "/repo", { worktree: "/wt/two" })
    const c = session("c", "/repo", { worktree: "/wt/one" })
    const { groups, left } = reviewGroupsOf(["a", "b", "c"], [c, b, a])
    expect(left).toBe(0)
    expect(groups.map((group) => group.folder)).toEqual(["/wt/one", "/wt/two"])
    expect(groups[0]?.sessions.map((one) => one.id)).toEqual(["a", "c"])
    expect(groups[0]?.recipient).toBe("c")
    expect(groups[1]?.recipient).toBe("b")
  })

  it("puts the sessions without a worktree in their folder", () => {
    const a = session("a", "/repo")
    const b = session("b", "/repo")
    const { groups } = reviewGroupsOf(["a", "b"], [a, b])
    expect(groups).toHaveLength(1)
    expect(groups[0]?.folder).toBe("/repo")
    expect(groups[0]?.recipient).toBe("b")
  })

  it("leaves out a session no longer held and one outside any workspace", () => {
    const a = session("a", "/repo")
    const loose = session("loose", "/tmp/x", { workspace: null })
    const { groups, left } = reviewGroupsOf(["gone", "a", "loose"], [a, loose])
    expect(left).toBe(2)
    expect(groups.map((group) => group.recipient)).toEqual(["a"])
  })

  it("counts a session named twice once", () => {
    const a = session("a", "/repo")
    const { groups, left } = reviewGroupsOf(["a", "a"], [a])
    expect(left).toBe(0)
    expect(groups[0]?.sessions).toHaveLength(1)
  })

  it("has no group when nothing is held", () => {
    expect(reviewGroupsOf(["a"], [])).toEqual({ groups: [], left: 1 })
  })
})

describe("recipientOf", () => {
  const group = reviewGroupsOf(["a", "b"], [session("a", "/repo"), session("b", "/repo")]).groups[0]
  if (group === undefined) throw new Error("no group")

  it("keeps my choice while it is in the group", () => {
    expect(recipientOf(group, "a")).toBe("a")
  })

  it("falls back on the last one when my choice is gone or none", () => {
    expect(recipientOf(group, "closed")).toBe("b")
    expect(recipientOf(group, undefined)).toBe("b")
  })
})

describe("sendEach", () => {
  const refused: Text = { literal: "This session is closed." }
  const failed: Text = { literal: "failed" }

  it("tells a refusal for its session and sends the others", async () => {
    const sent: Array<string> = []
    const outcome = await sendEach(
      ["a", "b", "c"],
      async (id) => {
        if (id === "b") return refused
        if (id === "c") throw new Error("lost")
        sent.push(id)
        return null
      },
      failed,
    )
    expect(sent).toEqual(["a"])
    expect(outcome).toEqual([
      { session: "a", refused: null },
      { session: "b", refused },
      { session: "c", refused: failed },
    ])
  })
})
