import { Schema } from "effect"
import { STATE_TYPES } from "../shared/model.ts"

/**
 * The fake Linear's world, kept by the sandbox in its home (`FakeStore`): a workspace of two teams,
 * `ENG` and `WEB`, sixty issues, a chain of blockers (`ENG-40` blocks `ENG-41`, which blocks
 * `ENG-43`), a parent issue (`ENG-31`), an issue without a description (`ENG-44`) and two views.
 * I am Ada, a member of both teams. A third team, `OPS`, is not mine: the copy does not hold its
 * issues, one of which (`OPS-3`) is a sub-issue of `ENG-31`.
 */

/** The made-up key the seed saves, and the one the fake accepts. */
export const FAKE_KEY = "lin_api_sandbox"

/** The key of the world in the fake's store, and of the requests it was asked. */
export const WORLD_KEY = "world"
export const ASKED_KEY = "asked"

/** What `many` adds. */
export const MANY = 1_200

const FakeStateSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: Schema.Literals(STATE_TYPES),
  position: Schema.Number,
})

export const FakeTeam = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  name: Schema.String,
  states: Schema.Array(FakeStateSchema),
  members: Schema.Array(Schema.String),
  cycle: Schema.NullOr(Schema.Struct({ id: Schema.String, number: Schema.Number })),
})
export type FakeTeam = typeof FakeTeam.Type

export const FakeUser = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  displayName: Schema.String,
})
export type FakeUser = typeof FakeUser.Type

export const FakeIssue = Schema.Struct({
  id: Schema.String,
  /** Its team's id. */
  team: Schema.String,
  number: Schema.Number,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  priority: Schema.Number,
  /** Its state's id. */
  state: Schema.String,
  assignee: Schema.NullOr(Schema.String),
  labels: Schema.Array(Schema.String),
  /** In its team's current cycle. */
  inCycle: Schema.Boolean,
  project: Schema.NullOr(Schema.String),
  parent: Schema.NullOr(Schema.String),
  estimate: Schema.NullOr(Schema.Number),
  dueDate: Schema.NullOr(Schema.String),
  /** The ids of the issues that block it. */
  blockedBy: Schema.Array(Schema.String),
  attachments: Schema.Array(Schema.Struct({ url: Schema.String, title: Schema.String })),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  completedAt: Schema.NullOr(Schema.String),
  canceledAt: Schema.NullOr(Schema.String),
  archivedAt: Schema.NullOr(Schema.String),
})
export type FakeIssue = typeof FakeIssue.Type

export const FakeLinear = Schema.Struct({
  me: Schema.String,
  organization: Schema.Struct({ id: Schema.String, name: Schema.String, urlKey: Schema.String }),
  users: Schema.Array(FakeUser),
  teams: Schema.Array(FakeTeam),
  labels: Schema.Array(
    Schema.Struct({ id: Schema.String, name: Schema.String, team: Schema.NullOr(Schema.String) }),
  ),
  projects: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
  /** Linear views: the open issues of `team` (any when null) that have one of `labels` (any when none). */
  views: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      team: Schema.NullOr(Schema.String),
      labels: Schema.Array(Schema.String),
    }),
  ),
  issues: Schema.Array(FakeIssue),
  /** Linear cannot be reached: every request is a 503. */
  down: Schema.Boolean,
  /** The key may not write: every mutation is `FORBIDDEN`. */
  readOnly: Schema.Boolean,
  /** What the key used of its hour, and when the hour starts again. */
  used: Schema.Struct({ requests: Schema.Number, points: Schema.Number, resetAt: Schema.Number }),
  /** Pages of `CopyIssues` it still answers before it is down; `null`: no end. For the tests. */
  copyPagesLeft: Schema.NullOr(Schema.Number),
  /** `many` was played. */
  many: Schema.Boolean,
  /**
   * A mutation gets no answer (a 503): `lost`, it is not taken either; `kept`, it is. For the
   * tests of a write Linear did not answer.
   */
  unanswered: Schema.optionalKey(Schema.Literals(["lost", "kept"])),
  /** What Linear notifies me of: newest first in its answer, 50 at most. */
  notifications: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        type: Schema.String,
        issue: Schema.String,
        createdAt: Schema.String,
      }),
    ),
  ),
  /** The comments written through the API, beside those `commentsOf` makes up. */
  comments: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        issue: Schema.String,
        body: Schema.String,
        createdAt: Schema.String,
        author: Schema.String,
      }),
    ),
  ),
})
export type FakeLinear = typeof FakeLinear.Type

/** What the fake was asked, the latest last, 500 at most: what the tests count. */
export const Asked = Schema.Array(
  Schema.Struct({ operation: Schema.String, after: Schema.NullOr(Schema.String) }),
)
export type Asked = typeof Asked.Type

export const ASKED_AT_MOST = 500

const HOUR = 3_600_000
const DAY = 86_400_000

const STATES = [
  ["triage", "Triage", "triage"],
  ["backlog", "Backlog", "backlog"],
  ["todo", "Todo", "unstarted"],
  ["progress", "In Progress", "started"],
  ["review", "In Review", "started"],
  ["done", "Done", "completed"],
  ["canceled", "Canceled", "canceled"],
  // Every team of Linear has one.
  ["duplicate", "Duplicate", "duplicate"],
] as const

type StateSlug = (typeof STATES)[number][0]

const stateId = (team: string, slug: StateSlug) => `${team}-state-${slug}`

const teamOf = (key: string, name: string, members: ReadonlyArray<string>, cycle: number) => {
  const id = `team-${key.toLowerCase()}`
  return {
    id,
    key,
    name,
    states: STATES.map(([slug, label, type], position) => ({
      id: stateId(id, slug),
      name: label,
      type,
      position,
    })),
    members: [...members],
    cycle: { id: `${id}-cycle-${cycle}`, number: cycle },
  } satisfies FakeTeam
}

const ADA = "user-ada"
const ANA = "user-ana"
const BOB = "user-bob"

const TITLES = [
  "Show the totals per month",
  "Keep the filters in the address",
  "Sort the invoices by due date",
  "Warn before a long import",
  "Name the files after the client",
  "Retry a failed upload",
  "Read the settings once",
  "Speed up the search",
  "Explain an empty list",
  "Accept a comma as decimal mark",
  "Trim the names on save",
  "Group the payments by client",
] as const

/** One issue, with what a test or a cue needs to say; the rest made up. */
interface Spec {
  readonly team: FakeTeam
  readonly number: number
  readonly title: string
  readonly state: StateSlug
  readonly assignee?: string | null
  readonly priority?: number
  readonly description?: string | null
  readonly labels?: ReadonlyArray<string>
  readonly project?: string | null
  readonly parent?: number
  readonly blockedBy?: ReadonlyArray<number>
  readonly closedDaysAgo?: number
}

const issueIdOf = (team: FakeTeam, number: number) => `issue-${team.key.toLowerCase()}-${number}`

const issueOf = (spec: Spec, at: number, now: number): FakeIssue => {
  const closed =
    spec.closedDaysAgo === undefined ? null : new Date(now - spec.closedDaysAgo * DAY).toISOString()
  return {
    id: issueIdOf(spec.team, spec.number),
    team: spec.team.id,
    number: spec.number,
    title: spec.title,
    description:
      spec.description === undefined
        ? `What ${spec.title.toLowerCase()} means for the people who use it, and how to know it works.`
        : spec.description,
    priority: spec.priority ?? 3,
    state: stateId(spec.team.id, spec.state),
    assignee: spec.assignee === undefined ? null : spec.assignee,
    labels: [...(spec.labels ?? [])],
    inCycle: spec.state === "todo" || spec.state === "progress" || spec.state === "review",
    project: spec.project ?? null,
    parent: spec.parent === undefined ? null : issueIdOf(spec.team, spec.parent),
    estimate: spec.number % 3 === 0 ? 2 : null,
    dueDate: null,
    blockedBy: (spec.blockedBy ?? []).map((number) => issueIdOf(spec.team, number)),
    attachments: [],
    createdAt: new Date(now - (90 - (at % 80)) * DAY).toISOString(),
    // Each its own minute: the copy orders by the last change.
    updatedAt: new Date(now - HOUR - at * 60_000).toISOString(),
    completedAt: spec.state === "done" ? closed : null,
    canceledAt: spec.state === "canceled" ? closed : null,
    archivedAt: null,
  }
}

/** The world the sandbox starts with: sixty issues, as of `now`. */
export const initialWorld = (now: number): FakeLinear => {
  const eng = teamOf("ENG", "Engineering", [ADA, ANA, BOB], 12)
  const web = teamOf("WEB", "Web", [ADA, ANA], 7)
  const ops = teamOf("OPS", "Operations", [ANA, BOB], 3)
  const named: Record<number, Omit<Spec, "team" | "number">> = {
    1: { title: "Crash when the list is empty", state: "triage", assignee: null, priority: 1 },
    2: { title: "Rename the export button", state: "done", assignee: ADA, closedDaysAgo: 5 },
    7: {
      title: "Round VAT per line",
      state: "progress",
      assignee: ADA,
      priority: 2,
      labels: ["label-bug"],
    },
    9: { title: "Cache the totals", state: "review", assignee: ADA },
    12: { title: "Retry webhooks", state: "review", assignee: ADA, labels: ["label-api"] },
    18: { title: "Write the logs as JSON", state: "todo", assignee: ADA },
    31: {
      title: "Export as CSV",
      state: "progress",
      assignee: ADA,
      priority: 2,
      project: "project-exports",
    },
    33: {
      title: "Fix time zones",
      state: "todo",
      assignee: ADA,
      priority: 2,
      labels: ["label-bug"],
    },
    35: { title: "Paginate exports", state: "progress", assignee: ADA, project: "project-exports" },
    40: { title: "Reject empty files", state: "todo", assignee: ADA, priority: 2 },
    41: { title: "Import a folder", state: "todo", assignee: ADA, blockedBy: [40] },
    42: { title: "Export the filters", state: "done", assignee: ANA, parent: 31, closedDaysAgo: 3 },
    43: { title: "Export as Excel", state: "todo", assignee: BOB, parent: 31, blockedBy: [41] },
    44: { title: "Bulk delete", state: "todo", assignee: ADA, description: null },
    45: { title: "Export a summary", state: "backlog", assignee: null, parent: 31, priority: 4 },
  }
  const generic = (team: FakeTeam, number: number, at: number): Omit<Spec, "team" | "number"> => ({
    title: TITLES[at % TITLES.length] ?? "Tidy up",
    state: (["backlog", "todo", "todo", "progress", "backlog"] as const)[at % 5] ?? "backlog",
    assignee: [ANA, BOB, null][at % 3] ?? null,
    priority: at % 5,
    labels: at % 4 === 0 ? ["label-ui"] : [],
    ...(team.key === "WEB" && number === 3 ? { assignee: ADA } : {}),
  })
  const issues: Array<FakeIssue> = []
  let at = 0
  for (let number = 1; number <= 45; number++) {
    issues.push(
      issueOf({ team: eng, number, ...(named[number] ?? generic(eng, number, at)) }, at, now),
    )
    at++
  }
  for (let number = 1; number <= 15; number++) {
    const spec =
      number === 1
        ? { title: "The header jumps on scroll", state: "triage" as const, assignee: null }
        : number === 2
          ? {
              title: "Drop the old logo",
              state: "canceled" as const,
              assignee: ANA,
              closedDaysAgo: 10,
            }
          : generic(web, number, at)
    issues.push(issueOf({ team: web, number, ...spec }, at, now))
    at++
  }
  // Not a team of mine: never copied, read when its page is opened.
  issues.push({
    ...issueOf(
      {
        team: ops,
        number: 3,
        title: "Serve the exports from a bucket",
        state: "todo",
        assignee: BOB,
      },
      at,
      now,
    ),
    parent: issueIdOf(eng, 31),
  })
  return {
    me: ADA,
    organization: { id: "org-acme", name: "Acme", urlKey: "acme" },
    users: [
      { id: ADA, name: "Ada Lovelace", displayName: "ada" },
      { id: ANA, name: "Ana Pérez", displayName: "ana" },
      { id: BOB, name: "Bob Martin", displayName: "bob" },
    ],
    teams: [eng, web, ops],
    labels: [
      { id: "label-bug", name: "bug", team: null },
      { id: "label-api", name: "api", team: eng.id },
      { id: "label-ui", name: "ui", team: null },
    ],
    projects: [
      { id: "project-exports", name: "Exports" },
      { id: "project-billing", name: "Billing" },
    ],
    views: [
      { id: "view-api-bugs", name: "API bugs", team: "ENG", labels: ["label-bug", "label-api"] },
      { id: "view-design", name: "Design", team: "WEB", labels: ["label-ui"] },
    ],
    issues,
    down: false,
    readOnly: false,
    used: { requests: 0, points: 0, resetAt: now + HOUR },
    copyPagesLeft: null,
    many: false,
  }
}

/** `many`: 1,200 issues more, half in each of my teams, nobody's, never closed. Played once. */
export const many = (world: FakeLinear, now: number): FakeLinear => {
  if (world.many) return world
  const added: Array<FakeIssue> = []
  // My teams' alone: those the copy reads.
  const mine = world.teams.filter((team) => team.members.includes(world.me))
  for (let n = 0; n < MANY; n++) {
    const team = mine[n % mine.length]
    if (team === undefined) break
    const number = 100 + Math.floor(n / mine.length)
    added.push(
      issueOf(
        {
          team,
          number,
          title: `${TITLES[n % TITLES.length] ?? "Tidy up"} (${number})`,
          state: n % 2 === 0 ? "backlog" : "todo",
          assignee: null,
          priority: n % 5,
        },
        100 + n,
        now,
      ),
    )
  }
  // Just made, a millisecond apart: newer than any change the copy read.
  const made = added.map((issue, n) => ({
    ...issue,
    createdAt: new Date(now - n).toISOString(),
    updatedAt: new Date(now - n).toISOString(),
  }))
  return { ...world, issues: [...world.issues, ...made], many: true }
}

/** Linear asks to slow down: a tenth of the hour's points left, the hour starting again in 2 min. */
export const rateLimited = (world: FakeLinear, now: number): FakeLinear => ({
  ...world,
  used: { ...world.used, points: 2_700_000, resetAt: now + 2 * 60_000 },
})

export const down = (world: FakeLinear): FakeLinear => ({ ...world, down: true })
export const up = (world: FakeLinear): FakeLinear => ({ ...world, down: false })
export const readOnly = (world: FakeLinear): FakeLinear => ({ ...world, readOnly: true })

/** `issue` changed by Ana in Linear, `now`: what the copy's next live pass reads. */
const changedByAna = (
  world: FakeLinear,
  id: string,
  now: number,
  change: (issue: FakeIssue) => Partial<FakeIssue>,
): FakeLinear => ({
  ...world,
  issues: world.issues.map((issue) =>
    issue.id === id
      ? { ...issue, ...change(issue), updatedAt: new Date(now).toISOString() }
      : issue,
  ),
})

/** The issue `ENG-31`, `Export as CSV`, which a session may work on. */
export const ENG_31 = "issue-eng-31"

/** `issue-canceled`: Ana moves `ENG-31` to Canceled. */
export const issueCanceled = (world: FakeLinear, now: number): FakeLinear =>
  changedByAna(world, ENG_31, now, (issue) => ({
    state: stateId(issue.team, "canceled"),
    canceledAt: new Date(now).toISOString(),
  }))

/** `issue-description-edited`: Ana rewrites the description of `ENG-31`. */
export const issueDescriptionEdited = (world: FakeLinear, now: number): FakeLinear =>
  changedByAna(world, ENG_31, now, () => ({
    description: "We dropped CSV for this cycle: export as JSON instead, with the filters applied.",
  }))

/** `issue-state-changed`: Ana moves `ENG-33` to In Progress. */
export const issueStateChanged = (world: FakeLinear, now: number): FakeLinear =>
  changedByAna(world, "issue-eng-33", now, (issue) => ({
    state: stateId(issue.team, "progress"),
  }))

/** `issue-moved-team`: Ana moves `ENG-35` to WEB; its id stays, its key changes. */
export const issueMovedTeam = (world: FakeLinear, now: number): FakeLinear => {
  const web = world.teams.find((team) => team.key === "WEB")
  if (web === undefined) return world
  const number =
    Math.max(0, ...world.issues.filter((one) => one.team === web.id).map((one) => one.number)) + 1
  return changedByAna(world, "issue-eng-35", now, (issue) => {
    const slug = issue.state.slice(issue.state.lastIndexOf("-state-") + "-state-".length)
    return { team: web.id, number, state: `${web.id}-state-${slug}` }
  })
}

/** `issue-assigned`: Ana assigns `ENG-45`, `Export a summary`, to me. */
export const issueAssigned = (world: FakeLinear, now: number): FakeLinear =>
  changedByAna(world, "issue-eng-45", now, () => ({ assignee: world.me }))

/**
 * `issue-unblocked`: Ana completes `ENG-40`, the only open blocker of `ENG-41`. Linear does not
 * touch `ENG-41`: the copy carries the blocker's state to it.
 */
export const issueUnblocked = (world: FakeLinear, now: number): FakeLinear =>
  changedByAna(world, "issue-eng-40", now, (issue) => ({
    state: stateId(issue.team, "done"),
    completedAt: new Date(now).toISOString(),
  }))

/** `issue-commented`: Ana comments on `ENG-7`, and Linear notifies me. */
export const issueCommented = (world: FakeLinear, now: number): FakeLinear => {
  const at = new Date(now).toISOString()
  const n = (world.comments ?? []).length + 1
  return {
    ...world,
    comments: [
      ...(world.comments ?? []),
      {
        id: `comment-eng-7-ana-${n}`,
        issue: "issue-eng-7",
        body: "Rounding per line is settled: go ahead.",
        createdAt: at,
        author: "Ana Pérez",
      },
    ],
    notifications: [
      { id: `notification-${n}`, type: "issueNewComment", issue: "issue-eng-7", createdAt: at },
      ...(world.notifications ?? []),
    ].slice(0, 50),
  }
}

/** A comment of the fake: on an issue, by someone, at a time. */
export interface FakeComment {
  readonly id: string
  readonly body: string
  readonly createdAt: string
  readonly author: string
}

/**
 * The comments of an issue: a few on `ENG-31` and `ENG-7`, none elsewhere. Made from the issue
 * alone, so that a world kept by a sandbox before them has them too.
 */
export const commentsOf = (issue: FakeIssue): ReadonlyArray<FakeComment> => {
  const at = (minutes: number) =>
    new Date(Date.parse(issue.updatedAt) + minutes * 60_000).toISOString()
  if (issue.id === "issue-eng-31") {
    return [
      {
        id: "comment-eng-31-1",
        body: "Which columns do we export? The visible ones, I think.",
        createdAt: at(-120),
        author: "Bob Martin",
      },
      {
        id: "comment-eng-31-2",
        body: "We dropped CSV for this cycle: Excel first.",
        createdAt: at(-1),
        author: "Ana Pérez",
      },
    ]
  }
  if (issue.id === "issue-eng-7") {
    return [
      {
        id: "comment-eng-7-1",
        body: "Rounding per line, not on the total: see the accountant's note.",
        createdAt: at(-30),
        author: "Ana Pérez",
      },
    ]
  }
  return []
}
