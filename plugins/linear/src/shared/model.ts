import {
  LinkedEnd,
  SessionStatus,
  TargetActivity,
  Text,
  WorkspaceChoice,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * What the plugin knows of Linear, as every side reads it: an issue as the copy keeps it, the
 * teams it is copied from, and how the copy goes. Never a color of Linear's: the interface has the
 * theme's tokens only.
 */

/** The plugin's id; the catalog says `linear.issue`. */
export const PLUGIN_ID = "linear"

/** The issue kind, by its whole name. */
export const ISSUE_KIND = "linear.issue"

/** Linear's state types, in the order of an issue's life. */
export const STATE_TYPES = [
  "triage",
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
  "duplicate",
] as const
export type StateType = (typeof STATE_TYPES)[number]

/** The state types of a closed issue. */
export const CLOSED_TYPES: ReadonlyArray<StateType> = ["completed", "canceled", "duplicate"]

/** Where an issue stands in Linear (`stageOf`), for the recommendations; `blocked` is a block. */
export const STAGE_IDS = ["triage", "backlog", "refine", "ready", "started", "blocked"] as const
export type StageId = (typeof STAGE_IDS)[number]

/** Linear's priorities: 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
export const PRIORITIES = [0, 1, 2, 3, 4] as const
export type Priority = (typeof PRIORITIES)[number]

export const IssueState = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: Schema.Literals(STATE_TYPES),
})
export type IssueState = typeof IssueState.Type

/** A person of Linear: `handle` is their display name (`ada`), never an email. */
export const Person = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  handle: Schema.String,
})
export type Person = typeof Person.Type

export const Issue = Schema.Struct({
  /** Linear's uuid: the key changes when the issue moves to another team. */
  id: Schema.String,
  key: Schema.String,
  title: Schema.String,
  url: Schema.String,
  description: Schema.String,
  team: Schema.Struct({ id: Schema.String, key: Schema.String }),
  state: IssueState,
  priority: Schema.Literals(PRIORITIES),
  assignee: Schema.NullOr(Person),
  mine: Schema.Boolean,
  labels: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
  cycle: Schema.NullOr(
    Schema.Struct({ id: Schema.String, number: Schema.Number, current: Schema.Boolean }),
  ),
  project: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  parent: Schema.NullOr(Schema.Struct({ id: Schema.String, key: Schema.String })),
  estimate: Schema.NullOr(Schema.Number),
  dueDate: Schema.NullOr(Schema.String),
  branchName: Schema.String,
  attachments: Schema.Array(Schema.Struct({ url: Schema.String, title: Schema.String })),
  blockers: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      key: Schema.String,
      stateType: Schema.Literals(STATE_TYPES),
    }),
  ),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  closedAt: Schema.NullOr(Schema.String),
})
export type Issue = typeof Issue.Type

/** Whether an issue is open: its state is neither done, canceled nor duplicate. */
export const isOpen = (issue: Pick<Issue, "state">): boolean =>
  !CLOSED_TYPES.includes(issue.state.type)

/** The keys of the blockers of `issue` that are still open. */
export const openBlockersOf = (issue: Pick<Issue, "blockers">): ReadonlyArray<string> =>
  issue.blockers.filter((one) => !CLOSED_TYPES.includes(one.stateType)).map((one) => one.key)

/** A team as the copy keeps it: its states, in Linear's order, and its current cycle. */
export const Team = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  name: Schema.String,
  states: Schema.Array(IssueState),
  activeCycle: Schema.NullOr(Schema.Struct({ id: Schema.String, number: Schema.Number })),
  /** The state Linear moves an issue to when work starts on it (`gitAutomationStates`). */
  startState: Schema.NullOr(Schema.String),
  /** Its members' ids. */
  members: Schema.Array(Schema.String),
})
export type Team = typeof Team.Type

/** A view I made in Linear, that a view of mine may follow (`linear_view:<id>`). */
export const LinearView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** Its team's key, `null` for a view of the whole workspace. */
  team: Schema.NullOr(Schema.String),
})
export type LinearView = typeof LinearView.Type

/** A view I made: a name and a filter, one file each in the project (`views/<id>.json`). */
export const IssueView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  filter: Schema.String,
})
export type IssueView = typeof IssueView.Type

/** Where the copy stands: kept in a row of the store, written in the same batch as the issues. */
export const Cursor = Schema.Struct({
  organization: Schema.String,
  me: Schema.String,
  phase: Schema.Literals(["copy", "live"]),
  /** Linear's page cursor while copying. */
  after: Schema.NullOr(Schema.String),
  /** When the last complete pass began, ISO. */
  through: Schema.String,
  checkedAt: Schema.Number,
  organizationAt: Schema.Number,
  /** 5,000 issues reached. */
  cut: Schema.Boolean,
})
export type Cursor = typeof Cursor.Type

/** The cursor's row: the cursor, and what the first read learned of the workspace and of me. */
export const CursorRow = Schema.Struct({
  ...Cursor.fields,
  organizationName: Schema.String,
  organizationKey: Schema.String,
  /** The keys of the teams the copy reads. */
  teams: Schema.Array(Schema.String),
  linearViews: Schema.Array(LinearView),
})
export type CursorRow = typeof CursorRow.Type

/** How the copy goes: `mine` before the first read gave a cursor. */
export const SyncPhase = Schema.Literals(["mine", "copy", "live"])
export type SyncPhase = typeof SyncPhase.Type

/** A file the person writes that cannot be read: named as the repository has it, with why. */
export const UnreadableFile = Schema.Struct({ file: Schema.String, reason: Text })
export type UnreadableFile = typeof UnreadableFile.Type

/** Linear as the page knows it, at once and on every change (`WatchLinear`). */
export const LinearState = Schema.TaggedUnion({
  /** No key in the vault: nothing is read. */
  NotConfigured: {},
  Ready: {
    /** `null` until the first read answered. */
    me: Schema.NullOr(Person),
    organization: Schema.NullOr(
      Schema.Struct({ id: Schema.String, name: Schema.String, urlKey: Schema.String }),
    ),
    teams: Schema.Array(
      Schema.Struct({ id: Schema.String, key: Schema.String, name: Schema.String }),
    ),
    /** My views, files of the project's `linear/views/`, by id. */
    views: Schema.Array(IssueView),
    /** The files of `views/` that cannot be read, named and left as they are. */
    unreadableViews: Schema.Array(UnreadableFile),
    /** The folder rules of `folders/` that cannot be read, named and left as they are. */
    unreadableFolders: Schema.Array(UnreadableFile),
    linearViews: Schema.Array(LinearView),
    writes: Schema.Struct({
      allowed: Schema.Boolean,
      readOnlyTeams: Schema.Array(Schema.String),
    }),
    sync: Schema.Struct({
      phase: SyncPhase,
      /** The issues the copy holds. */
      copied: Schema.Number,
      /** The keys of the teams it reads. */
      teams: Schema.Array(Schema.String),
      cut: Schema.Boolean,
    }),
    /** Until when Linear asked to slow down, epoch ms: regular reads wait for it. */
    pausedUntil: Schema.NullOr(Schema.Number),
    behind: Schema.Number,
    drifted: Schema.Number,
    /** How many open issues need me (`stepOf`'s `needsMe`): the navigation's badge. */
    needsMe: Schema.Number,
  },
})
export type LinearState = typeof LinearState.Type

/**
 * Where an issue stands here, as the list groups it (`stepOf`), most urgent first: what Daive sees
 * (a session asks, an agent works, a merge request is ready), then what Linear says.
 */
export const STEP_IDS = [
  "needsMe",
  "working",
  "upNext",
  "review",
  "started",
  "ready",
  "refine",
  "blocked",
  "triage",
  "backlog",
  "done",
] as const
export type StepId = (typeof STEP_IDS)[number]

/** What a change in Linear under an agent may concern: never the text, only these names. */
export const DRIFT_FIELDS = ["state", "assignee", "title", "description", "priority"] as const
export type DriftField = (typeof DRIFT_FIELDS)[number]

/** A session opened by a run on an issue, as its row names it. */
export const WorkSession = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  status: SessionStatus,
})
export type WorkSession = typeof WorkSession.Type

/** What Daive sees of an issue: computed by the plugin, never stored. */
export const Work = Schema.Struct({
  /** Its runs and the sessions they opened (`activityOf`); `null` when nothing works or waits. */
  activity: Schema.NullOr(TargetActivity),
  /** The sessions runs on it opened, most recent first. */
  sessions: Schema.Array(WorkSession),
  /** A run's checkout, or a worktree whose branch names it. */
  branch: Schema.NullOr(Schema.String),
  /** What other kinds link to it (`Catalog.linkedOf`), with what their stages mean. */
  ends: Schema.Array(LinkedEnd),
})
export type Work = typeof Work.Type

/** Nothing of Daive on an issue. */
export const NO_WORK: Work = { activity: null, sessions: [], branch: null, ends: [] }

/**
 * What changed in Linear while an agent works on the issue, not by Daive: the names of the fields,
 * its states when the state moved, when, and the sessions that work on it.
 */
export const Drift = Schema.Struct({
  fields: Schema.Array(Schema.Literals(DRIFT_FIELDS)),
  /** When `state` moved. */
  from: Schema.NullOr(IssueState),
  to: Schema.NullOr(IssueState),
  at: Schema.Number,
  sessions: Schema.Array(Schema.String),
})
export type Drift = typeof Drift.Type

/** The gaps, `start` before `link`. */
export const GAP_IDS = ["start", "link"] as const
export type GapId = (typeof GAP_IDS)[number]

export const Gap = Schema.Struct({
  kind: Schema.Literals(GAP_IDS),
  /** `start`: the state it moves to. */
  to: Schema.NullOr(IssueState),
  /** `start`: nobody has it, so I take it. */
  assignMe: Schema.Boolean,
  /** `link`: the address to attach, and its title. */
  attach: Schema.NullOr(Schema.Struct({ url: Schema.String, title: Schema.String })),
  /** What Daive saw (`A session works on it here`). */
  evidence: Text,
  /** The evidence is certain: the gap is checked in advance. */
  certain: Schema.Boolean,
})
export type Gap = typeof Gap.Type

/** An issue as the list shows it. */
export const IssueItem = Schema.Struct({
  issue: Issue,
  /** Its stage, `null` once closed. */
  stage: Schema.NullOr(Schema.Literals(STAGE_IDS)),
  /** Where it stands here (`stepOf`), and the rule that said so. */
  step: Schema.Literals(STEP_IDS),
  why: Text,
  work: Work,
  drift: Schema.NullOr(Drift),
  /** Where Linear is behind what Daive sees (`gapOf`), unless I ignored it. */
  gap: Schema.NullOr(Gap),
  /** The keys of its open blockers. */
  blockedBy: Schema.Array(Schema.String),
})
export type IssueItem = typeof IssueItem.Type

/** The list of a view: 500 items at most, and how many match. */
export const IssuesPage = Schema.Struct({ items: Schema.Array(IssueItem), total: Schema.Number })
export type IssuesPage = typeof IssuesPage.Type

/** The most items `WatchIssues` sends. */
export const ISSUES_AT_MOST = 500

/** The fixed views of the list: mine, and every issue copied. Ids no view of mine is given. */
export const LIST_VIEWS = ["mine", "all"] as const

/** The view the list opens on. */
export const DEFAULT_VIEW = "mine"

/** The most views I may make. */
export const MAX_VIEWS = 100

/** What the list of a view is asked: the view, and the filter written above it (text, maybe empty). */
export const IssuesQuery = Schema.Struct({ view: Schema.String, filter: Schema.String })
export type IssuesQuery = typeof IssuesQuery.Type

/** A comment of an issue, as its page shows it: who wrote it (a person, a bot or someone outside). */
export const IssueComment = Schema.Struct({
  id: Schema.String,
  body: Schema.String,
  createdAt: Schema.String,
  url: Schema.String,
  author: Schema.String,
  /** Written from outside the workspace (`externalUser`) or by an integration (`botActor`). */
  by: Schema.Literals(["person", "bot", "outside"]),
})
export type IssueComment = typeof IssueComment.Type

/**
 * A sub-issue: from the copy when it holds it (its title and state then), else by its key alone
 * until Linear said more (a team the copy does not hold).
 */
export const SubIssue = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  title: Schema.NullOr(Schema.String),
  state: Schema.NullOr(Schema.Struct({ name: Schema.String, type: Schema.Literals(STATE_TYPES) })),
  /** The copy holds it: its page opens at once. */
  copied: Schema.Boolean,
})
export type SubIssue = typeof SubIssue.Type

/**
 * What a `Start` on an issue starts from: its only open blocker, its state's name, and the branch
 * it is worked on here (`null`: the default branch, the blocker has none here).
 */
export const StartsFrom = Schema.Struct({
  blocker: Schema.String,
  state: Schema.NullOr(Schema.String),
  branch: Schema.NullOr(Schema.String),
})
export type StartsFrom = typeof StartsFrom.Type

/** Where a start moves an issue in Linear: its team's start state, and me when nobody has it. */
export const StartMove = Schema.Struct({ to: IssueState, assignMe: Schema.Boolean })
export type StartMove = typeof StartMove.Type

/** The types of state a start moves an issue out of. */
export const NOT_STARTED_TYPES: ReadonlyArray<StateType> = ["triage", "backlog", "unstarted"]

/**
 * Where a start moves `issue`: its team's start state (`gitAutomationStates`, else its first
 * `started` state), and me when nobody has it; `null` once Linear says it started, or ended.
 */
export const startMoveOf = (
  issue: Pick<Issue, "state" | "assignee">,
  team: Pick<Team, "states" | "startState"> | null,
): StartMove | null => {
  if (team === null || !NOT_STARTED_TYPES.includes(issue.state.type)) return null
  const to =
    team.states.find((state) => state.id === team.startState) ??
    team.states.find((state) => state.type === "started")
  return to === undefined ? null : { to, assignMe: issue.assignee === null }
}

/**
 * The page of an issue (`WatchIssue`): the issue from the copy (so that it opens offline), its
 * sub-issues, its comments as Linear last gave them (`null` before they were read), why they
 * could not be read now, and the folder a `Start` on it goes to.
 */
export const IssueDetail = Schema.Struct({
  item: IssueItem,
  subIssues: Schema.Array(SubIssue),
  comments: Schema.NullOr(Schema.Array(IssueComment)),
  /** When the comments were read, epoch ms. */
  commentsAt: Schema.NullOr(Schema.Number),
  /** Why the last read of the comments failed (`Comments not read: Linear cannot be reached.`). */
  commentsFailed: Schema.NullOr(Text),
  folder: WorkspaceChoice,
  /** The filter of the folder rule that chose it (`team:ENG`), `null` when none did. */
  folderRule: Schema.NullOr(Schema.String),
  /** What a `Start` on it starts from, when exactly one open issue blocks it. */
  startsFrom: Schema.NullOr(StartsFrom),
  /**
   * Where a start moves it in Linear (its team's start state, and me when nobody has it), while
   * Linear still says triage, backlog or unstarted; `null` otherwise.
   */
  start: Schema.NullOr(StartMove),
  /** When the last run on it was made, epoch ms; `null` before any. */
  lastRunAt: Schema.NullOr(Schema.Number),
})
export type IssueDetail = typeof IssueDetail.Type

/** What a team offers its issues: the pickers' values (`ListTeamValues`). */
export const TeamValues = Schema.Struct({
  states: Schema.Array(IssueState),
  labels: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
  members: Schema.Array(Person),
  projects: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
  cycles: Schema.Array(Schema.Struct({ id: Schema.String, number: Schema.Number })),
})
export type TeamValues = typeof TeamValues.Type

/** How many issues opened outside the copy are kept read at most. */
export const OPENED_AT_MOST = 50

/** The most changes `ApplyIssueChanges` takes at once. */
export const CHANGES_AT_MOST = 50

/**
 * A change I make on an issue (`ApplyIssueChanges`): what I had in front of me, and what to set.
 * If Linear says otherwise than `expect`, nothing is written. Ids of Linear: a state, a person
 * (`null`: nobody), labels.
 */
export const IssueChange = Schema.Struct({
  id: Schema.String,
  /** What I had in front of me: if Linear says otherwise, nothing is written. */
  expect: Schema.Struct({
    state: Schema.optionalKey(Schema.String),
    assignee: Schema.optionalKey(Schema.NullOr(Schema.String)),
    priority: Schema.optionalKey(Schema.Number),
    labels: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  /** At least one. */
  set: Schema.Struct({
    state: Schema.optionalKey(Schema.String),
    assignee: Schema.optionalKey(Schema.NullOr(Schema.String)),
    priority: Schema.optionalKey(Schema.Number),
    addLabels: Schema.optionalKey(Schema.Array(Schema.String)),
    removeLabels: Schema.optionalKey(Schema.Array(Schema.String)),
    attach: Schema.optionalKey(Schema.Struct({ url: Schema.String, title: Schema.String })),
  }),
})
export type IssueChange = typeof IssueChange.Type

/**
 * How a change ended: `done`; `moved`, Linear said otherwise than I had in front of me and nothing
 * was sent (`message` says what it says now); `refused`, before anything left or by Linear;
 * `unknown`, Linear did not answer and reading it again does not show the change.
 */
export const ChangeResult = Schema.Struct({
  id: Schema.String,
  outcome: Schema.Literals(["done", "moved", "refused", "unknown"]),
  message: Schema.NullOr(Text),
})
export type ChangeResult = typeof ChangeResult.Type

/** A new issue (`CreateIssue`): its team (key or id), a title, a description, its parent's key. */
export const NewIssue = Schema.Struct({
  team: Schema.String,
  title: Schema.String,
  description: Schema.String,
  /** The key of its parent: a sub-issue. */
  parent: Schema.NullOr(Schema.String),
})
export type NewIssue = typeof NewIssue.Type
