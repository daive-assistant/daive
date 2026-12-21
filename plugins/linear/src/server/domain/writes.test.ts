import { describe, expect, it } from "@effect/vitest"
import type { Issue, IssueChange } from "../../shared/model.ts"
import { appliedOf, movedOf, requestOf, WRITE_MUTATIONS, writesOf } from "./writes.ts"

const issue: Issue = {
  id: "i-7",
  key: "ENG-7",
  title: "Round VAT per line",
  url: "https://linear.app/acme/issue/ENG-7",
  description: "",
  team: { id: "t-eng", key: "ENG" },
  state: { id: "s-todo", name: "Todo", type: "unstarted" },
  priority: 3,
  assignee: null,
  mine: false,
  labels: [{ id: "l-bug", name: "bug" }],
  cycle: null,
  project: null,
  parent: null,
  estimate: null,
  dueDate: null,
  branchName: "",
  attachments: [],
  blockers: [],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  closedAt: null,
}

const change = (part: Partial<IssueChange>): IssueChange => ({
  id: issue.id,
  expect: {},
  set: {},
  ...part,
})

describe("a change of an issue", () => {
  it("is moved when a field it expected is no longer so, said with what it is now", () => {
    expect(movedOf(change({ expect: { state: "s-todo" } }), issue)).toBeNull()
    expect(
      movedOf(change({ expect: { state: "s-todo" } }), {
        ...issue,
        state: { id: "s-review", name: "In Review", type: "started" },
      }),
    ).toEqual({ key: "linear.write.moved.state", params: { now: "In Review" } })
    expect(movedOf(change({ expect: { assignee: "u-ana" } }), issue)).toEqual({
      key: "linear.write.moved.unassigned",
    })
    expect(movedOf(change({ expect: { labels: ["l-bug"] } }), issue)).toBeNull()
    expect(movedOf(change({ expect: { labels: [] } }), issue)).not.toBeNull()
  })

  it("writes only what differs, an update then the link", () => {
    const set = change({
      set: {
        state: "s-todo",
        assignee: "u-ada",
        addLabels: ["l-bug", "l-api"],
        removeLabels: ["l-ui"],
        attach: { url: "https://git.example.com/acme/web/-/merge_requests/60", title: "!60" },
      },
    })
    expect(writesOf(set, issue)).toEqual([
      { _tag: "UpdateIssue", id: "i-7", input: { assigneeId: "u-ada", addedLabelIds: ["l-api"] } },
      {
        _tag: "AttachLink",
        issueId: "i-7",
        url: "https://git.example.com/acme/web/-/merge_requests/60",
        title: "!60",
      },
    ])
    expect(appliedOf(set, issue)).toBe(false)
    expect(appliedOf(change({ set: { state: "s-todo" } }), issue)).toBe(true)
  })

  it("leaves as a mutation of the closed list, its input cut to its fields", () => {
    const request = requestOf({
      _tag: "UpdateIssue",
      id: "i-7",
      input: { stateId: "s-done", ...({ teamId: "t-other" } as object) },
    })
    expect(request.operation).toBe("issueUpdate")
    expect(request.query).toBe(WRITE_MUTATIONS.issueUpdate.query)
    expect(request.variables).toEqual({ id: "i-7", input: { stateId: "s-done" } })
    expect(
      requestOf({ _tag: "AttachLink", issueId: "i-7", url: "https://x", title: "x" }).variables,
    ).toEqual({ issueId: "i-7", url: "https://x", title: "x" })
  })
})
