import type { LinkedEnd, TargetActivity } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { gapOf, isIgnored, LINK_DELAY_MS, type TeamFlow } from "./gaps.ts"
import { type Issue, NO_WORK, type Work } from "./model.ts"

/** `ENG-35`, Todo and nobody's: what a test changes what it needs of. */
const anIssue = (change: Partial<Issue> = {}): Issue => ({
  id: "issue-eng-35",
  key: "ENG-35",
  title: "Paginate exports",
  url: "https://linear.app/acme/issue/ENG-35",
  description: "Exports come in pages.",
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
  branchName: "eng-35-paginate-exports",
  attachments: [],
  blockers: [],
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-20T09:00:00.000Z",
  closedAt: null,
  ...change,
})

const PROGRESS = { id: "progress", name: "In Progress", type: "started" } as const
const REVIEW = { id: "review", name: "In Review", type: "started" } as const
const TEAM: TeamFlow = {
  states: [{ id: "todo", name: "Todo", type: "unstarted" }, REVIEW, PROGRESS],
  startState: "progress",
}

const MR_URL = "https://git.example.com/acme/web/-/merge_requests/60"

const mergeRequest = (change: Partial<LinkedEnd> = {}): LinkedEnd => ({
  target: {
    ref: { kind: "gitlab.merge_request", id: "60" },
    label: "!60",
    title: "Paginate exports",
    url: MR_URL,
    href: null,
    stages: [],
  },
  relation: "produced",
  certainty: "certain",
  traits: ["open"],
  ...change,
})

const session: Work["sessions"][number] = { id: "session-1", title: "ENG-35", status: "running" }

const activity: TargetActivity = {
  target: { kind: "linear.issue", id: "issue-eng-35" },
  activity: "running",
  runs: ["run-1"],
  sessions: [],
  waitingFor: null,
  reason: null,
  since: 0,
}

const work = (change: Partial<Work>): Work => ({ ...NO_WORK, ...change })

const keyOf = (text: { readonly key?: string } | object) => ("key" in text ? text.key : null)

const NOW = 1_000_000_000

describe("gapOf, at most one gap", () => {
  it("nothing done here: no gap", () => {
    expect(gapOf(anIssue(), NO_WORK, TEAM, null, NOW)).toBeNull()
  })

  it("start: a session works on it while Linear says Todo, to the start state and me, certain", () => {
    const gap = gapOf(anIssue(), work({ sessions: [session] }), TEAM, null, NOW)
    expect(gap).toMatchObject({ kind: "start", to: PROGRESS, assignMe: true, certain: true })
    expect(keyOf(gap?.evidence ?? {})).toBe("linear.gap.evidence.session")
  })

  it("start: a run with no session yet is certain too; someone has it, nobody is assigned", () => {
    const taken = anIssue({ assignee: { id: "user-ana", name: "Ana", handle: "ana" } })
    const gap = gapOf(taken, work({ activity }), TEAM, null, NOW)
    expect(gap).toMatchObject({ kind: "start", assignMe: false, certain: true })
  })

  it("start: without a start state, the team's first started state", () => {
    const gap = gapOf(anIssue(), work({ activity }), { ...TEAM, startState: null }, null, NOW)
    expect(gap?.to).toEqual(REVIEW)
  })

  it("start: a branch here, or a worktree that names it, is a guess, unchecked", () => {
    const branch = gapOf(anIssue(), work({ branch: "eng-35-logs" }), TEAM, null, NOW)
    expect(branch).toMatchObject({ kind: "start", certain: false })
    expect(keyOf(branch?.evidence ?? {})).toBe("linear.gap.evidence.branch")
    const worktree = mergeRequest({
      target: { ...mergeRequest().target, ref: { kind: "worktree", id: "w" }, url: null },
      relation: "mentions",
      certainty: "guessed",
    })
    const guessed = gapOf(anIssue(), work({ ends: [worktree] }), TEAM, null, NOW)
    expect(guessed).toMatchObject({ kind: "start", certain: false })
    expect(keyOf(guessed?.evidence ?? {})).toBe("linear.gap.evidence.guessed")
  })

  it("start: another issue linked, or the folder it is in, is no work on it", () => {
    const parent = mergeRequest({
      target: { ...mergeRequest().target, ref: { kind: "linear.issue", id: "p" } },
      relation: "linear.parent",
    })
    const folder = mergeRequest({
      target: { ...mergeRequest().target, ref: { kind: "workspace", id: "w" }, url: null },
      relation: "in",
    })
    expect(gapOf(anIssue(), work({ ends: [parent, folder] }), TEAM, 0, NOW)).toBeNull()
  })

  it("start: started, closed, or a team without a started state: none", () => {
    const busy = work({ sessions: [session] })
    expect(gapOf(anIssue({ state: PROGRESS }), busy, TEAM, null, NOW)).toBeNull()
    const done = anIssue({ state: { id: "done", name: "Done", type: "completed" } })
    expect(gapOf(done, busy, TEAM, null, NOW)).toBeNull()
    expect(gapOf(anIssue(), busy, { states: [], startState: null }, null, NOW)).toBeNull()
  })

  it("start before link", () => {
    const gap = gapOf(anIssue(), work({ ends: [mergeRequest()] }), TEAM, 0, NOW)
    expect(gap?.kind).toBe("start")
  })

  it("link: a merge request a run produced, missing in Linear for 10 minutes: attach it, certain", () => {
    const started = anIssue({ state: PROGRESS })
    const gap = gapOf(started, work({ ends: [mergeRequest()] }), TEAM, NOW - LINK_DELAY_MS, NOW)
    expect(gap).toMatchObject({
      kind: "link",
      to: null,
      assignMe: false,
      attach: { url: MR_URL, title: "!60 Paginate exports" },
      certain: true,
    })
    expect(gap?.evidence).toEqual({
      key: "linear.gap.evidence.produced",
      params: { key: "ENG-35" },
    })
  })

  it("link: 9 minutes, nothing", () => {
    const started = anIssue({ state: PROGRESS })
    const since = NOW - 9 * 60_000
    expect(gapOf(started, work({ ends: [mergeRequest()] }), TEAM, since, NOW)).toBeNull()
    expect(gapOf(started, work({ ends: [mergeRequest()] }), TEAM, null, NOW)).toBeNull()
  })

  it("link: Linear holds the address already: none", () => {
    const attached = anIssue({
      state: PROGRESS,
      attachments: [{ url: `${MR_URL}/`, title: "!60" }],
    })
    expect(gapOf(attached, work({ ends: [mergeRequest()] }), TEAM, 0, NOW)).toBeNull()
  })

  it("link: a guessed link counts, unchecked", () => {
    const guessed = mergeRequest({ relation: "mentions", certainty: "guessed" })
    const gap = gapOf(anIssue({ state: PROGRESS }), work({ ends: [guessed] }), TEAM, 0, NOW)
    expect(gap).toMatchObject({ kind: "link", certain: false })
  })
})

describe("an ignored gap", () => {
  it("stays silent while it stays the same, and speaks once it moves elsewhere", () => {
    const gap = gapOf(anIssue(), work({ activity }), TEAM, null, NOW)
    if (gap === null) throw new Error("no gap")
    const ignored = [{ id: "issue-eng-35", kind: "start" as const, to: "progress" }]
    expect(isIgnored(ignored, "issue-eng-35", gap)).toBe(true)
    expect(isIgnored(ignored, "issue-eng-36", gap)).toBe(false)
    expect(isIgnored(ignored, "issue-eng-35", { ...gap, to: REVIEW })).toBe(false)
  })

  it("start ignored: a link missing for 10 minutes is still proposed, until ignored too", () => {
    const ignored = [{ id: "issue-eng-35", kind: "start" as const, to: "progress" }]
    const off = (one: Parameters<typeof isIgnored>[2]) => isIgnored(ignored, "issue-eng-35", one)
    const busy = work({ activity, ends: [mergeRequest()] })
    const gap = gapOf(anIssue(), busy, TEAM, NOW - LINK_DELAY_MS, NOW, off)
    expect(gap).toMatchObject({ kind: "link", attach: { url: MR_URL } })
    expect(gapOf(anIssue(), busy, TEAM, NOW - 9 * 60_000, NOW, off)).toBeNull()
    const both = [...ignored, { id: "issue-eng-35", kind: "link" as const, to: MR_URL }]
    expect(
      gapOf(anIssue(), busy, TEAM, NOW - LINK_DELAY_MS, NOW, (one) =>
        isIgnored(both, "issue-eng-35", one),
      ),
    ).toBeNull()
  })
})
