import { describe, expect, it } from "@effect/vitest"
import { driftOf, driftOfEntry, stillWorked, withDrift } from "./drift.ts"
import type { Issue, IssueState } from "./model.ts"

const PROGRESS: IssueState = { id: "progress", name: "In Progress", type: "started" }
const CANCELED: IssueState = { id: "canceled", name: "Canceled", type: "canceled" }

const anIssue = (change: Partial<Issue> = {}): Issue => ({
  id: "issue-eng-31",
  key: "ENG-31",
  title: "Export as CSV",
  url: "https://linear.app/acme/issue/ENG-31",
  description: "Users export the visible rows as CSV.",
  team: { id: "team-eng", key: "ENG" },
  state: PROGRESS,
  priority: 2,
  assignee: { id: "user-ada", name: "Ada Lovelace", handle: "ada" },
  mine: true,
  labels: [],
  cycle: null,
  project: null,
  parent: null,
  estimate: null,
  dueDate: null,
  branchName: "",
  attachments: [],
  blockers: [],
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-20T09:00:00.000Z",
  closedAt: null,
  ...change,
})

describe("driftOf", () => {
  it("names the fields that moved, in order, never their text", () => {
    const before = anIssue()
    expect(driftOf(before, before)).toEqual([])
    expect(
      driftOf(
        before,
        anIssue({
          state: CANCELED,
          description: "Dropped.",
          priority: 1,
          assignee: null,
          title: "Export",
        }),
      ),
    ).toEqual(["state", "assignee", "title", "description", "priority"])
  })

  it("leaves what is not watched: labels, the cycle, the time", () => {
    const after = anIssue({
      labels: [{ id: "l", name: "api" }],
      updatedAt: "2026-12-21T00:00:00.000Z",
    })
    expect(driftOf(anIssue(), after)).toEqual([])
  })
})

describe("the drifts kept", () => {
  it("joins a second change of the same issue: fields together, the first state kept", () => {
    const before = anIssue()
    const edited = anIssue({ description: "Dropped." })
    const once = withDrift([], {
      before,
      after: edited,
      fields: ["description"],
      sessions: ["s1"],
      at: 1,
    })
    expect(once).toEqual([
      {
        id: "issue-eng-31",
        fields: ["description"],
        from: null,
        to: null,
        at: 1,
        sessions: ["s1"],
      },
    ])
    const twice = withDrift(once, {
      before: edited,
      after: anIssue({ description: "Dropped.", state: CANCELED }),
      fields: ["state"],
      sessions: ["s1"],
      at: 2,
    })
    expect(twice).toEqual([
      {
        id: "issue-eng-31",
        fields: ["state", "description"],
        from: "progress",
        to: "canceled",
        at: 2,
        sessions: ["s1"],
      },
    ])
    const states = new Map([
      ["progress", PROGRESS],
      ["canceled", CANCELED],
    ])
    const [entry] = twice
    expect(entry === undefined ? null : driftOfEntry(entry, states)).toEqual({
      fields: ["state", "description"],
      from: PROGRESS,
      to: CANCELED,
      at: 2,
      sessions: ["s1"],
    })
  })

  it("goes once none of its sessions is left", () => {
    const held = withDrift([], {
      before: anIssue(),
      after: anIssue({ state: CANCELED }),
      fields: ["state"],
      sessions: ["s1", "s2"],
      at: 1,
    })
    expect(stillWorked(held, new Set(["s2"]))).toHaveLength(1)
    expect(stillWorked(held, new Set(["s3"]))).toEqual([])
  })
})
