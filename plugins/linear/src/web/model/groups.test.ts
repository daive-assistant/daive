import { describe, expect, it } from "@effect/vitest"
import type { Issue, IssueItem } from "../../shared/model.ts"
import { groupLookOf, groupsOf, orderedItems } from "./groups.ts"

const item = (key: string, more: Partial<Issue> = {}): IssueItem => ({
  issue: {
    id: key,
    key,
    title: key,
    url: "",
    description: "",
    team: { id: "team-eng", key: "ENG" },
    state: { id: "todo", name: "Todo", type: "unstarted" },
    priority: 3,
    assignee: null,
    mine: false,
    labels: [],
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
    ...more,
  },
  stage: "ready",
  blockedBy: [],
})

const keys = (items: ReadonlyArray<IssueItem>) => items.map((one) => one.issue.key)

describe("the grouping and the sort of the list", () => {
  const items = [
    item("ENG-1", { state: { id: "p", name: "In Progress", type: "started" }, priority: 4 }),
    item("ENG-2", { priority: 0, updatedAt: "2026-12-05T00:00:00.000Z" }),
    item("ENG-3", { priority: 1, cycle: { id: "c12", number: 12, current: true } }),
    item("ENG-4", { state: { id: "b", name: "Backlog", type: "backlog" }, dueDate: "2026-12-24" }),
    item("ENG-5", {
      assignee: { id: "u", name: "Ana Pérez", handle: "ana" },
      dueDate: "2026-12-22",
    }),
  ]

  it("groups by state in the order of an issue's life, by priority within", () => {
    const groups = groupsOf(items, "state", "priority")
    expect(groups.map((one) => groupLookOf("state", one.key))).toEqual([
      { _tag: "State", type: "backlog", name: "Backlog" },
      { _tag: "State", type: "unstarted", name: "Todo" },
      { _tag: "State", type: "started", name: "In Progress" },
    ])
    expect(keys(groups[1]?.items ?? [])).toEqual(["ENG-3", "ENG-5", "ENG-2"])
  })

  it("groups by priority, urgent first and none last", () => {
    expect(groupsOf(items, "priority", "priority").map((one) => one.look)).toEqual([
      { _tag: "Priority", priority: "urgent" },
      { _tag: "Priority", priority: "medium" },
      { _tag: "Priority", priority: "low" },
      { _tag: "Priority", priority: "none" },
    ])
  })

  it("puts those without a cycle, a project or a person last", () => {
    expect(groupsOf(items, "cycle", "priority").map((one) => one.look)).toEqual([
      { _tag: "Cycle", number: 12, current: true },
      { _tag: "Cycle", number: null, current: false },
    ])
    expect(groupsOf(items, "assignee", "priority").map((one) => one.look)).toEqual([
      { _tag: "Assignee", name: "Ana Pérez" },
      { _tag: "Assignee", name: null },
    ])
    expect(groupsOf(items, "project", "priority").map((one) => one.look)).toEqual([
      { _tag: "Project", name: null },
    ])
  })

  it("sorts by the latest change, by the soonest due date", () => {
    expect(keys(orderedItems(items, "project", "updated"))[0]).toBe("ENG-2")
    expect(keys(orderedItems(items, "project", "dueDate")).slice(0, 2)).toEqual(["ENG-5", "ENG-4"])
  })
})
