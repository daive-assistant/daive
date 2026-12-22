import { describe, expect, it } from "@effect/vitest"
import type { CursorRow, Issue, Team } from "../../shared/model.ts"
import {
  CHECK_EVERY_MS,
  CLOSED_FOR_MS,
  carriedBlockers,
  changeWanted,
  copiedTeamsOf,
  copyFilterOf,
  isCopied,
  ORGANIZATION_EVERY_MS,
  OVERLAP_MS,
  pauseOf,
  planOf,
} from "./copy.ts"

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

const NOW = Date.parse("2026-12-21T12:00:00.000Z")

const cursor = (change: Partial<CursorRow> = {}): CursorRow => ({
  organization: "org-acme",
  me: "user-ada",
  phase: "live",
  after: null,
  through: new Date(NOW - 60_000).toISOString(),
  checkedAt: NOW - 1_000,
  organizationAt: NOW - 1_000,
  cut: false,
  organizationName: "Acme",
  organizationKey: "acme",
  teams: ["ENG"],
  linearViews: [],
  ...change,
})

const team = (id: string, key: string): Team => ({
  id,
  key,
  name: key,
  states: [],
  activeCycle: null,
  startState: null,
  members: [],
})

describe("the phases of a read", () => {
  it("start without a cursor, or on a first read", () => {
    expect(planOf(null, false, NOW)).toEqual({ _tag: "Start" })
    expect(planOf(cursor(), true, NOW)).toEqual({ _tag: "Start" })
  })

  it("go on copying from where the cursor stopped, after a restart too", () => {
    expect(planOf(cursor({ phase: "copy", after: "page-3" }), false, NOW)).toEqual({
      _tag: "Copy",
      after: "page-3",
      organization: false,
    })
  })

  it("read the changes since the last pass began, two minutes before", () => {
    const plan = planOf(cursor(), false, NOW)
    expect(plan).toEqual({
      _tag: "Live",
      since: new Date(NOW - 60_000 - OVERLAP_MS).toISOString(),
      check: false,
      organization: false,
    })
  })

  it("list every issue again each hour, and read the workspace again each ten minutes", () => {
    const plan = planOf(
      cursor({ checkedAt: NOW - CHECK_EVERY_MS, organizationAt: NOW - ORGANIZATION_EVERY_MS }),
      false,
      NOW,
    )
    expect(plan).toMatchObject({ _tag: "Live", check: true, organization: true })
  })
})

describe("the copy's filter", () => {
  it("is my teams' issues or mine, open or closed less than 30 days ago", () => {
    expect(copyFilterOf(["team-eng"], NOW)).toEqual({
      and: [
        { or: [{ team: { id: { in: ["team-eng"] } } }, { assignee: { isMe: { eq: true } } }] },
        {
          or: [
            { state: { type: { nin: ["completed", "canceled", "duplicate"] } } },
            { completedAt: { gt: new Date(NOW - CLOSED_FOR_MS).toISOString() } },
            { canceledAt: { gt: new Date(NOW - CLOSED_FOR_MS).toISOString() } },
          ],
        },
      ],
    })
  })

  it("keeps my issues of another team, and a recently closed one", () => {
    const teams = new Set(["team-eng"])
    const other = { id: "team-ops", key: "OPS" }
    expect(isCopied(anIssue({ team: other }), teams, NOW)).toBe(true)
    expect(isCopied(anIssue({ team: other, mine: false }), teams, NOW)).toBe(false)
    const done = { id: "done", name: "Done", type: "completed" as const }
    const closed = (daysAgo: number) =>
      anIssue({ state: done, closedAt: new Date(NOW - daysAgo * 86_400_000).toISOString() })
    expect(isCopied(closed(29), teams, NOW)).toBe(true)
    expect(isCopied(closed(31), teams, NOW)).toBe(false)
  })

  it("copies the teams the settings name, else those I am a member of", () => {
    const teams = [team("team-eng", "ENG"), team("team-web", "WEB"), team("team-ops", "OPS")]
    expect(copiedTeamsOf(["web"], teams, ["team-eng"]).map((one) => one.key)).toEqual(["WEB"])
    expect(copiedTeamsOf([], teams, ["team-eng", "team-ops"]).map((one) => one.key)).toEqual([
      "ENG",
      "OPS",
    ])
  })
})

describe("a change Linear lists", () => {
  const change = (patch: Partial<Parameters<typeof changeWanted>[0]> = {}) => ({
    id: "issue-eng-7",
    updatedAt: "2026-12-21T11:00:00.000Z",
    archivedAt: null,
    team: { id: "team-eng" },
    assignee: null,
    state: { type: "unstarted" as const },
    ...patch,
  })
  const input = { teamIds: new Set(["team-eng"]), me: "user-ada", held: undefined }

  it("is read when it may pass the filter, or the copy holds it", () => {
    expect(changeWanted(change(), input)).toBe("read")
    const ops = { team: { id: "team-ops" } }
    expect(changeWanted(change({ ...ops, assignee: { id: "user-ada" } }), input)).toBe("read")
    expect(changeWanted(change(ops), input)).toBe("nothing")
    expect(changeWanted(change(ops), { ...input, held: anIssue() })).toBe("read")
  })

  it("is not read again when the copy has that version", () => {
    const held = anIssue({ updatedAt: "2026-12-21T11:00:00.000Z" })
    expect(changeWanted(change(), { ...input, held })).toBe("nothing")
  })

  it("leaves the copy once archived", () => {
    const archived = change({ archivedAt: "2026-12-21T11:00:00.000Z" })
    expect(changeWanted(archived, { ...input, held: anIssue() })).toBe("gone")
    expect(changeWanted(archived, input)).toBe("nothing")
  })

  it("carries a blocker's new state to the issues it blocks", () => {
    const blocked = anIssue({
      id: "issue-eng-41",
      key: "ENG-41",
      blockers: [{ id: "issue-eng-40", key: "ENG-40", stateType: "unstarted" }],
    })
    const blocker = anIssue({
      id: "issue-eng-40",
      key: "ENG-40",
      state: { id: "done", name: "Done", type: "completed" },
    })
    const held = new Map([[blocked.id, blocked]])
    expect(carriedBlockers(held, [blocker])).toEqual([
      { ...blocked, blockers: [{ id: "issue-eng-40", key: "ENG-40", stateType: "completed" }] },
    ])
    expect(carriedBlockers(held, [{ ...blocker, state: blocked.state }])).toEqual([])
  })
})

describe("Linear's limits", () => {
  const limits = {
    requestsRemaining: 2_000,
    requestsLimit: 2_500,
    requestsReset: NOW + 600_000,
    complexityRemaining: 2_000_000,
    complexityLimit: 3_000_000,
    complexityReset: NOW + 900_000,
  }

  it("let the reads go while a fifth of the hour is left", () => {
    expect(pauseOf(limits, NOW)).toBeNull()
  })

  it("hold them until the reset once requests or points run low", () => {
    expect(pauseOf({ ...limits, requestsRemaining: 400 }, NOW)).toBe(NOW + 600_000)
    expect(pauseOf({ ...limits, complexityRemaining: 500_000 }, NOW)).toBe(NOW + 900_000)
  })

  it("wait a minute when Linear says no reset", () => {
    expect(pauseOf({ ...limits, requestsRemaining: 1, requestsReset: null }, NOW)).toBe(
      NOW + 60_000,
    )
  })
})
