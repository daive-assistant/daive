import { describe, expect, it } from "@effect/vitest"
import { type Issue, type IssueItem, NO_WORK, type StepId } from "../../shared/model.ts"
import { groupLookOf, groupsOf, orderedItems, shownOf } from "./groups.ts"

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
  step: "ready",
  why: { literal: "" },
  work: NO_WORK,
  drift: null,
  gap: null,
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

describe("the grouping by step", () => {
  const stepped = (key: string, step: StepId): IssueItem => ({ ...item(key), step })
  const items = [
    stepped("ENG-1", "done"),
    stepped("ENG-2", "ready"),
    stepped("ENG-3", "needsMe"),
    stepped("ENG-4", "backlog"),
    stepped("ENG-5", "working"),
    stepped("ENG-6", "backlog"),
  ]

  it("orders the steps, what needs me first", () => {
    expect(groupsOf(items, "step", "priority").map((one) => one.look)).toEqual([
      { _tag: "Step", step: "needsMe" },
      { _tag: "Step", step: "working" },
      { _tag: "Step", step: "ready" },
      { _tag: "Step", step: "backlog" },
      { _tag: "Step", step: "done" },
    ])
  })

  it("folds Backlog and Done in a sentence until opened, then shows a page at a time", () => {
    const ordered = orderedItems(items, "step", "priority")
    const shown = shownOf(ordered, "step", new Set(), 200)
    expect(keys(shown.rows)).toEqual(["ENG-3", "ENG-5", "ENG-2"])
    expect(shown.folded).toEqual([
      { step: "backlog", count: 2 },
      { step: "done", count: 1 },
    ])
    const opened = shownOf(ordered, "step", new Set<StepId>(["backlog"]), 4)
    expect(keys(opened.rows)).toEqual(["ENG-3", "ENG-5", "ENG-2", "ENG-4"])
    expect(opened.more).toBe(1)
    expect(opened.folded).toEqual([{ step: "done", count: 1 }])
    // Grouped otherwise, nothing is folded.
    expect(shownOf(ordered, "state", new Set(), 200).rows).toHaveLength(6)
  })

  it("keeps the focused row in its group until the focus leaves", () => {
    const moved = [...items.filter((one) => one.issue.key !== "ENG-3"), stepped("ENG-3", "working")]
    const pinned = { id: "ENG-3", group: "00:needsMe" }
    const groups = groupsOf(moved, "step", "priority")
    expect(groups[0]?.look).toEqual({ _tag: "Step", step: "working" })
    expect(keys(orderedItems(moved, "step", "priority", pinned))[0]).toBe("ENG-3")
    expect(
      shownOf(orderedItems(moved, "step", "priority", pinned), "step", new Set(), 200, pinned)
        .rows[0]?.issue.key,
    ).toBe("ENG-3")
  })
})
