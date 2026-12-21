import { describe, expect, it } from "@effect/vitest"
import type { Issue } from "./model.ts"
import { stageOf } from "./stages.ts"

/** An issue of ENG, open and described, which a test changes what it needs of. */
const anIssue = (change: Partial<Issue> = {}): Issue => ({
  id: "issue-eng-7",
  key: "ENG-7",
  title: "Round VAT per line",
  url: "https://linear.app/acme/issue/ENG-7",
  description: "Each line rounds its own VAT.",
  team: { id: "team-eng", key: "ENG" },
  state: { id: "todo", name: "Todo", type: "unstarted" },
  priority: 2,
  assignee: { id: "user-ada", name: "Ada Lovelace", handle: "ada" },
  mine: true,
  labels: [{ id: "label-bug", name: "bug" }],
  cycle: null,
  project: null,
  parent: null,
  estimate: null,
  dueDate: null,
  branchName: "ada/eng-7-round-vat-per-line",
  attachments: [],
  blockers: [],
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-20T09:00:00.000Z",
  closedAt: null,
  ...change,
})

const state = (
  type: "triage" | "backlog" | "unstarted" | "started" | "completed" | "canceled",
) => ({
  id: type,
  name: type,
  type,
})

describe("stageOf", () => {
  it("says triage and backlog by the state's type", () => {
    expect(stageOf(anIssue({ state: state("triage") }))).toBe("triage")
    expect(stageOf(anIssue({ state: state("backlog"), description: "" }))).toBe("backlog")
  })

  it("says blocked for an issue to do that an open issue blocks", () => {
    const blockers = [{ id: "issue-eng-40", key: "ENG-40", stateType: "unstarted" as const }]
    expect(stageOf(anIssue({ blockers }))).toBe("blocked")
  })

  it("forgets a blocker that is done or canceled", () => {
    const blockers = [
      { id: "issue-eng-40", key: "ENG-40", stateType: "completed" as const },
      { id: "issue-eng-39", key: "ENG-39", stateType: "canceled" as const },
    ]
    expect(stageOf(anIssue({ blockers }))).toBe("ready")
  })

  it("says refine for an issue to do with no description, spaces included", () => {
    expect(stageOf(anIssue({ description: "  \n " }))).toBe("refine")
  })

  it("says ready for an issue to do, described, that nothing blocks", () => {
    expect(stageOf(anIssue())).toBe("ready")
  })

  it("says started once Linear does, blocked or not", () => {
    const blockers = [{ id: "issue-eng-40", key: "ENG-40", stateType: "started" as const }]
    expect(stageOf(anIssue({ state: state("started"), blockers }))).toBe("started")
  })

  it("says nothing of a closed issue", () => {
    expect(stageOf(anIssue({ state: state("completed") }))).toBeNull()
    expect(stageOf(anIssue({ state: state("canceled") }))).toBeNull()
  })
})
