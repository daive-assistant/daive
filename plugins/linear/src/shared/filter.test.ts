import { describe, expect, it } from "@effect/vitest"
import {
  fieldsOfIssue,
  filterOf,
  ISSUE_FILTER,
  issueMatches,
  linearViewsOf,
  printIssueFilter,
} from "./filter.ts"
import type { Issue } from "./model.ts"

const issue = (more: Partial<Issue> = {}): Issue => ({
  id: "issue-eng-7",
  key: "ENG-7",
  title: "Round VAT per line",
  url: "https://linear.app/acme/issue/ENG-7",
  description: "Each line rounds its own VAT.",
  team: { id: "team-eng", key: "ENG" },
  state: { id: "progress", name: "In Progress", type: "started" },
  priority: 2,
  assignee: { id: "user-ada", name: "Ada Lovelace", handle: "ada" },
  mine: true,
  labels: [{ id: "label-bug", name: "bug" }],
  cycle: { id: "cycle-12", number: 12, current: true },
  project: { id: "project-billing", name: "Billing" },
  parent: null,
  estimate: 3,
  dueDate: "2026-12-01",
  branchName: "ada/eng-7-round-vat-per-line",
  attachments: [],
  blockers: [],
  createdAt: "2026-11-01T09:00:00.000Z",
  updatedAt: "2026-12-20T09:00:00.000Z",
  closedAt: null,
  ...more,
})

const CONTEXT = { linearViews: ["view-api-bugs"], today: "2026-12-21" }

const matches = (text: string, one: Issue = issue()) => {
  const parsed = filterOf(text)
  if (parsed._tag === "Error") throw new Error(`${text} does not read`)
  return issueMatches(parsed.filter, one, CONTEXT, "ada")
}

describe("the filter of the issues", () => {
  it("offers its fields in the spec's order, with their types", () => {
    expect(ISSUE_FILTER.fields.map((one) => `${one.name}:${one.type}`)).toEqual([
      "team:label",
      "state:label",
      "label:label",
      "project:label",
      "linear_view:label",
      "parent:label",
      "state_type:choice",
      "priority:choice",
      "cycle:choice",
      "assignee:person",
      "estimate:number",
      "blocked:flag",
      "overdue:flag",
      "title:contains",
      "key:contains",
    ])
  })

  it("reads a word alone as a search of the title and the key", () => {
    const parsed = filterOf("vat")
    expect(parsed._tag).toBe("Ok")
    if (parsed._tag === "Ok") expect(printIssueFilter(parsed.filter)).toBe("title:vat OR key:vat")
    expect(matches("vat")).toBe(true)
    expect(matches("VAT per")).toBe(true)
    expect(matches("eng-7")).toBe(true)
    expect(matches("csv")).toBe(false)
  })

  it("reads conditions as conditions: a flag, a keyword or a sign is no search", () => {
    expect(matches("team:ENG AND cycle:current AND NOT blocked")).toBe(true)
    expect(matches("blocked")).toBe(false)
    expect(matches("NOT blocked")).toBe(true)
    expect(matches("-blocked")).toBe(true)
    expect(matches("overdue")).toBe(true)
    expect(matches("estimate>2 AND priority:high")).toBe(true)
    expect(matches("assignee:me AND state_type:started")).toBe(true)
    expect(matches('label:bug AND project:Billing AND state:"In Progress"')).toBe(true)
    expect(matches("linear_view:view-api-bugs")).toBe(true)
    expect(filterOf("stage:ready")._tag).toBe("Error")
    expect(filterOf("team:ENG AND (")._tag).toBe("Error")
  })

  it("says what an issue's fields read", () => {
    const fields = fieldsOfIssue(
      issue({
        cycle: null,
        assignee: null,
        blockers: [{ id: "x", key: "ENG-40", stateType: "unstarted" }],
      }),
      { linearViews: [], today: "2026-11-01" },
    )
    expect(fields.cycle).toBe("none")
    expect(fields.assignee).toBe(null)
    expect(fields.blocked).toBe(true)
    expect(fields.overdue).toBe(false)
    expect(fields.priority).toBe("high")
  })

  it("names the Linear views a filter follows", () => {
    const parsed = filterOf(
      'linear_view:a OR (team:ENG AND NOT linear_view:"b c") OR linear_view:a',
    )
    expect(parsed._tag === "Ok" ? linearViewsOf(parsed.filter) : null).toEqual(["a", "b c"])
  })
})
