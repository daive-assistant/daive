import { DataSourceStatus, RemoteFailed, Text, WorkspaceChoice } from "@daive/sdk/contracts"
import { Schema } from "effect"

/** The plugin's id, which its routes, kinds and events are named under. */
export const PLUGIN_ID = "github"

/**
 * What the checks of a pull request's last commit say together. Only the required ones count, or
 * all of them when none is required: an optional check that fails is told on its own.
 */
export const CHECKS_STATUSES = ["running", "success", "failed", "none"] as const
export const ChecksStatus = Schema.Literals(CHECKS_STATUSES)
export type ChecksStatus = typeof ChecksStatus.Type

/**
 * How a pull request stands to me: I wrote it or it is assigned to me, I am one of its reviewers,
 * or it is someone else's that only a sync query brings (no stage of mine, no notice).
 */
export const Role = Schema.Literals(["mine", "review", "other"])
export type Role = typeof Role.Type

/** Every stage id, in the order of the rule table (most urgent first). */
export const STAGE_IDS = [
  "conflicts",
  "checksFailed",
  "changesRequested",
  "threads",
  "ready",
  "draft",
  "awaitingReview",
  "inReview",
  "toReview",
  "reviewing",
  "approved",
] as const
export const StageId = Schema.Literals(STAGE_IDS)
export type StageId = typeof StageId.Type

/**
 * Where a pull request stands in its own life, as the list shows it: one row of the rule table
 * (`server/domain/stages.ts`), its words in the reader's language.
 */
export const StageInfo = Schema.Struct({
  id: StageId,
  label: Text,
  /** The rule in plain words: "A required check failed". */
  rule: Text,
  tone: Schema.Literals(["ok", "warn", "danger", "neutral"]),
  /** A pull request at this stage waits for me. */
  attention: Schema.Boolean,
  /** The list's empty state for this stage. */
  empty: Text,
  /**
   * A block rather than a place in its life: it holds a pull request back whatever its stage
   * (a conflict, a failed check), several at once. Offered as a filter of the stage, not a tab.
   */
  block: Schema.Boolean,
})
export type StageInfo = typeof StageInfo.Type

/** The two fixed views. */
export const VIEW_IDS = ["mine", "toReview"] as const
export const ViewId = Schema.Literals(VIEW_IDS)
export type ViewId = typeof ViewId.Type

/** A view of pull requests: a fixed one, or one I made. */
export const ViewInfo = Schema.Struct({
  /** `mine`, `toReview`, or the id of one I made (`v1`). */
  id: Schema.String,
  label: Text,
  /** The stages shown as tabs in this view, in order. */
  stages: Schema.Array(StageId),
  /** Made by me, with a filter: editable, removable. */
  custom: Schema.Boolean,
})
export type ViewInfo = typeof ViewInfo.Type

/** How many views I may make. */
export const MAX_CUSTOM_VIEWS = 20

/**
 * A view I made: a name I chose (shown, never put in a notification) and its filter as text
 * (`shared/filter.ts`), stored as `printFilter` writes it. It reads nothing of GitHub: it shows the
 * synced pull requests its filter keeps.
 */
export const CustomView = Schema.Struct({
  /** `v1`, `v2`…: a `ViewInfo.id`, never one of the fixed views'. */
  id: Schema.String,
  name: Schema.String,
  filter: Schema.String,
})
export type CustomView = typeof CustomView.Type

/** How many filters I may make. */
export const MAX_CUSTOM_FILTERS = 20

/**
 * A filter I made: a name and conditions, as a view's, that narrow whichever view is shown; not a
 * view of its own.
 */
export const CustomFilter = Schema.Struct({
  /** `f1`, `f2`…: a `FilterInfo.id`. */
  id: Schema.String,
  name: Schema.String,
  filter: Schema.String,
})
export type CustomFilter = typeof CustomFilter.Type

/** The kind of a pull request outside the plugin: in events, notifications and `EntityRef`s. */
export const PULL_REQUEST_KIND = `${PLUGIN_ID}.pull_request`

/** The kind of an issue outside the plugin. */
export const ISSUE_KIND = `${PLUGIN_ID}.issue`

/** A person of GitHub, as the rows and the page show them: name, login, picture. */
export const Person = Schema.Struct({
  username: Schema.String,
  name: Schema.String,
  avatarUrl: Schema.NullOr(Schema.String),
})
export type Person = typeof Person.Type

/**
 * Where a reviewer stands: asked and awaited, or what their latest review says. `commented` is a
 * review that neither approves nor asks for changes.
 */
export const REVIEW_STATES = [
  "awaited",
  "commented",
  "requested_changes",
  "approved",
  "dismissed",
] as const
export const ReviewState = Schema.Literals(REVIEW_STATES)
export type ReviewState = typeof ReviewState.Type

/** What the reviews of a pull request say together, in GitHub's words. */
export const REVIEW_DECISIONS = ["approved", "changes_requested", "review_required"] as const

/** A reviewer: a person, or a team (`acme/backend`) that was asked. */
export const Reviewer = Schema.Struct({
  ...Person.fields,
  state: ReviewState,
  team: Schema.Boolean,
})
export type Reviewer = typeof Reviewer.Type

/** A label with GitHub's color (`#rrggbb`), its text color chosen for contrast. */
export const LabelLook = Schema.Struct({
  name: Schema.String,
  color: Schema.String,
  textColor: Schema.String,
})
export type LabelLook = typeof LabelLook.Type

/** An issue or a pull request another one names: what a link to it shows. */
export const Linked = Schema.Struct({
  id: Schema.String,
  /** `acme/api#41`. */
  reference: Schema.String,
  title: Schema.String,
  url: Schema.String,
  open: Schema.Boolean,
})
export type Linked = typeof Linked.Type

/**
 * What the rows and the page show beyond the stages: people with their pictures, reviewers with
 * their verdicts, labels in their colors, the size of the change. Names and labels are what
 * colleagues wrote: shown, never put in a notification.
 */
export const PullRequestExtras = Schema.Struct({
  author: Person,
  reviewers: Schema.Array(Reviewer),
  assignees: Schema.Array(Person),
  labels: Schema.Array(LabelLook),
  /** Files changed. */
  changesCount: Schema.Number,
  /** Lines added and deleted by its diff. */
  diffStats: Schema.Struct({ additions: Schema.Number, deletions: Schema.Number }),
  /** Comments on the pull request itself (those of a review are in its threads). */
  commentsCount: Schema.Number,
})
export type PullRequestExtras = typeof PullRequestExtras.Type

/**
 * A pull request as Daive holds it: what the list and the stages need. The title is the author's
 * text: it is shown, never put in a notification.
 */
export const PullRequest = Schema.Struct({
  /** GitHub's global id, stable. */
  id: Schema.String,
  number: Schema.Number,
  /** Its repository's full name (`acme/api`). */
  repository: Schema.String,
  repositoryId: Schema.String,
  /** Anyone may write in its repository: what is said there comes from outside. */
  isPublic: Schema.Boolean,
  title: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["open", "merged", "closed"]),
  sourceBranch: Schema.String,
  targetBranch: Schema.String,
  /** Its repository's default branch; `null` when GitHub did not say (an empty repository). */
  defaultBranch: Schema.NullOr(Schema.String),
  /** Its last commit. */
  headSha: Schema.String,
  /** Who wrote that commit, when GitHub knows them; and how many commits it has. */
  headAuthor: Schema.NullOr(Schema.String),
  commits: Schema.Number,
  /** Its source branch is in another repository: Daive can read it, not push to it. */
  fromFork: Schema.Boolean,
  author: Schema.String,
  authorName: Schema.String,
  labels: Schema.Array(Schema.String),
  draft: Schema.Boolean,
  hasConflicts: Schema.Boolean,
  /** GitHub's `mergeStateStatus` (`CLEAN`, `BLOCKED`, `BEHIND`…), which knows the branch's rules. */
  mergeState: Schema.String,
  /** GitHub said the two above; else they are what Daive knew, while GitHub computes them. */
  settled: Schema.Boolean,
  checks: ChecksStatus,
  checksUrl: Schema.String,
  /** The names of the checks that hold it back, and how many optional ones failed. */
  failedChecks: Schema.Array(Schema.String),
  optionalFailed: Schema.Number,
  /** The names of the checks that count and are not over yet. */
  awaitedChecks: Schema.Array(Schema.String),
  /** When the last of them ended; `null` before any did. */
  checksAt: Schema.NullOr(Schema.String),
  /** GitHub says its approval rules are met, or someone approved where there is none. */
  approved: Schema.Boolean,
  approvedByMe: Schema.Boolean,
  approvedBy: Schema.Array(Schema.String),
  /** Approvals still missing; `0` when none is asked for. */
  approvalsLeft: Schema.Number,
  /** Whose latest review asks for changes. */
  changesRequestedBy: Schema.Array(Schema.String),
  /** Everyone who reviewed it or was asked to, teams as `org/team`. */
  reviewers: Schema.Array(Schema.String),
  /** A review is asked of me, or of a team of mine. */
  askedOfMe: Schema.Boolean,
  reviewedByMe: Schema.Boolean,
  /** Someone who is neither its author nor a service account reviewed it. */
  reviewed: Schema.Boolean,
  /** Its review threads, and how many are unresolved. */
  threads: Schema.Number,
  unresolvedThreads: Schema.Number,
  /** Threads opened by someone who is neither me nor a service account, and those unresolved. */
  othersThreads: Schema.Number,
  othersUnresolved: Schema.Number,
  /** The issues it closes when it is merged. */
  closes: Schema.Array(Linked),
  role: Role,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  extras: PullRequestExtras,
})
export type PullRequest = typeof PullRequest.Type

/** Where a note of a diff sits: its file and line (a removed line has its old number). */
export const NotePosition = Schema.Struct({
  path: Schema.String,
  line: Schema.NullOr(Schema.Number),
  removed: Schema.Boolean,
})
export type NotePosition = typeof NotePosition.Type

/** A comment, as the page shows it. Its body is a colleague's text. */
export const DiscussionNote = Schema.Struct({
  /** GitHub's global id. */
  id: Schema.String,
  /** Its number in REST, which a reply names; `null` when GitHub gave none. */
  databaseId: Schema.NullOr(Schema.Number),
  author: Schema.NullOr(Person),
  body: Schema.String,
  createdAt: Schema.String,
  /** When it was edited after it was written; `null` otherwise. */
  editedAt: Schema.NullOr(Schema.String),
  url: Schema.NullOr(Schema.String),
  /** Longer than Daive shows: the rest is on GitHub. */
  cut: Schema.Boolean,
})
export type DiscussionNote = typeof DiscussionNote.Type

/**
 * What is said on a pull request: a `thread` of a review, on a line, can be resolved; a `comment`
 * stands on its own; a `review` is the verdict someone gave, with its text when it has one.
 */
export const Discussion = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["thread", "comment", "review"]),
  resolved: Schema.Boolean,
  resolvedBy: Schema.NullOr(Person),
  /** Its place on the diff; `null` on the whole pull request. */
  position: Schema.NullOr(NotePosition),
  /** The diff moved under it since. */
  outdated: Schema.Boolean,
  /** What the review says, for the kind `review`; `null` otherwise. */
  verdict: Schema.NullOr(ReviewState),
  notes: Schema.Array(DiscussionNote),
  /** It has more comments than Daive read. */
  notesCut: Schema.Boolean,
})
export type Discussion = typeof Discussion.Type

/** A check of the last commit: a job of GitHub Actions or another app's, or a commit status. */
export const CHECK_STATUSES = [
  "success",
  "failed",
  "running",
  "pending",
  "skipped",
  "neutral",
  "canceled",
] as const
export const Check = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** The workflow it is a job of, or the app that posted it. */
  group: Schema.NullOr(Schema.String),
  status: Schema.Literals(CHECK_STATUSES),
  /** The branch's rules ask for it: it holds the pull request back. */
  required: Schema.Boolean,
  url: Schema.NullOr(Schema.String),
  /** The run of GitHub Actions it is part of, which can be run again. */
  runId: Schema.NullOr(Schema.Number),
  description: Schema.NullOr(Schema.String),
  startedAt: Schema.NullOr(Schema.String),
  completedAt: Schema.NullOr(Schema.String),
})
export type Check = typeof Check.Type

/** The checks of a pull request's last commit, for its Checks tab. */
export const PullRequestChecks = Schema.Struct({
  sha: Schema.String,
  status: ChecksStatus,
  /** Those that failed first, the required ones before the others. */
  checks: Schema.Array(Check),
  /** How many GitHub has: more than `checks` when it has more than Daive reads. */
  total: Schema.Number,
  /** The token does not read every check: only GitHub Actions and commit statuses are here. */
  partial: Schema.Boolean,
})
export type PullRequestChecks = typeof PullRequestChecks.Type

const Milestone = Schema.Struct({ title: Schema.String, url: Schema.NullOr(Schema.String) })

/** What the page says of a pull request beyond the list's row. */
export const PullRequestFacts = Schema.Struct({
  mergedBy: Schema.NullOr(Person),
  mergedAt: Schema.NullOr(Schema.String),
  closedAt: Schema.NullOr(Schema.String),
  milestone: Schema.NullOr(Milestone),
  autoMerge: Schema.Boolean,
  /** My own review not sent yet, on GitHub: there is one at most. */
  draftReview: Schema.NullOr(Schema.String),
})
export type PullRequestFacts = typeof PullRequestFacts.Type

/**
 * A pull request as a list shows it: where it stands (its stage, and what blocks it), which of my
 * filters it passes, and when Daive last read it.
 */
export const PullRequestItem = Schema.Struct({
  pullRequest: PullRequest,
  stage: StageId,
  /** What holds it back whatever its stage, most urgent first; none for others' pull requests. */
  blocks: Schema.Array(StageId),
  /** The ids of the filters I made that it passes. */
  filters: Schema.Array(Schema.String),
  /** When a read of GitHub last gave it, epoch milliseconds. */
  fetchedAt: Schema.Number,
})
export type PullRequestItem = typeof PullRequestItem.Type

/** What the pull request page shows. */
export const PullRequestDetail = Schema.Struct({
  pullRequest: PullRequest,
  stage: StageId,
  blocks: Schema.Array(StageId),
  description: Schema.String,
  /** The description is longer than Daive keeps: `description` is its start. */
  descriptionCut: Schema.Boolean,
  facts: PullRequestFacts,
  discussions: Schema.Array(Discussion),
  /** GitHub has more threads or comments than Daive read. */
  discussionsCut: Schema.Boolean,
  checks: PullRequestChecks,
  /** Which of my workspaces its repository is in. */
  workspace: WorkspaceChoice,
  /** When GitHub was last read for it, epoch milliseconds. */
  readAt: Schema.Number,
})
export type PullRequestDetail = typeof PullRequestDetail.Type

/**
 * The pull requests of one view, as the list shows them, the latest activity first: every synced
 * pull request it keeps, so its total is their count.
 */
export const PullRequestView = Schema.Struct({
  view: ViewInfo,
  items: Schema.Array(PullRequestItem),
  /** How the reads of the synced pull requests go; `null` before their data source is opened. */
  status: Schema.NullOr(DataSourceStatus),
})
export type PullRequestView = typeof PullRequestView.Type

/**
 * GitHub's hourly limit, once it is almost used: the copy waits for `resetAt` (epoch
 * milliseconds); what I ask for still passes until `spent`.
 */
export const HourlyLimit = Schema.Struct({ resetAt: Schema.Number, spent: Schema.Boolean })
export type HourlyLimit = typeof HourlyLimit.Type

/**
 * A sync query GitHub gave fewer pull requests of than it holds: the list says so, never a silent
 * cut. `total` is `null` when GitHub does not say how many.
 */
export const SyncCut = Schema.Struct({
  query: Schema.String,
  read: Schema.Number,
  total: Schema.NullOr(Schema.Number),
})
export type SyncCut = typeof SyncCut.Type

/** Where the plugin stands, for the list page. */
export const GitHubState = Schema.TaggedUnion({
  /** No address or no token yet. */
  NotConfigured: {},
  Ready: {
    /** The two fixed views, then those I made, in their order. */
    views: Schema.Array(PullRequestView),
    /** Every synced open pull request, whatever the views it is in: what a view filters. */
    synced: Schema.Array(PullRequestItem),
    /** The sync queries GitHub gave fewer of than it holds. */
    cut: Schema.Array(SyncCut),
    /** Every stage, in the order of urgency, its rule in the words of the settings. */
    stages: Schema.Array(StageInfo),
    /** How many results GitHub refused to the token at the last read: an organization's rules. */
    refused: Schema.Number,
    /** The hourly limit once it is almost used; `null` while there is plenty. */
    limit: Schema.NullOr(HourlyLimit),
    /** The server's origin, to check pasted links against it. */
    origin: Schema.String,
    /** The views I made, in their order, with their filters as text. */
    customViews: Schema.Array(CustomView),
    /** The filters I made, in their order (`PullRequestItem.filters`). */
    filters: Schema.Array(CustomFilter),
    /** My login, for `me` in a filter; `null` until a read said it. */
    me: Schema.NullOr(Schema.String),
  },
})
export type GitHubState = typeof GitHubState.Type

/** A commit of a pull request. Its title is its author's text. */
export const PullRequestCommit = Schema.Struct({
  sha: Schema.String,
  shortId: Schema.String,
  title: Schema.String,
  authorName: Schema.String,
  authoredAt: Schema.String,
  url: Schema.NullOr(Schema.String),
})
export type PullRequestCommit = typeof PullRequestCommit.Type

export const PullRequestCommits = Schema.Struct({
  commits: Schema.Array(PullRequestCommit),
  /** How many more GitHub has than Daive read. */
  more: Schema.Number,
})
export type PullRequestCommits = typeof PullRequestCommits.Type

// ——— Issues ———

/** The stages of an issue, in order: what it needs next. */
export const ISSUE_STAGE_IDS = ["blocked", "todo", "inProgress", "closed"] as const
export const IssueStageId = Schema.Literals(ISSUE_STAGE_IDS)
export type IssueStageId = typeof IssueStageId.Type

/** Why an issue was closed, as GitHub says it. */
export const CLOSE_REASONS = ["completed", "not_planned", "duplicate"] as const
export const CloseReason = Schema.Literals(CLOSE_REASONS)
export type CloseReason = typeof CloseReason.Type

/** An issue as Daive holds it. Its title is its author's text, never put in a notification. */
export const Issue = Schema.Struct({
  /** GitHub's global id; an issue moved to another repository gets a new one. */
  id: Schema.String,
  number: Schema.Number,
  repository: Schema.String,
  repositoryId: Schema.String,
  /** Anyone may write in its repository: what is said there comes from outside. */
  isPublic: Schema.Boolean,
  title: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["open", "closed"]),
  /** Why it is closed; `null` while it is open, or when GitHub does not say. */
  reason: Schema.NullOr(CloseReason),
  author: Person,
  assignees: Schema.Array(Person),
  labels: Schema.Array(LabelLook),
  /** Its type (`Bug`, `Feature`), where the organization has them. */
  type: Schema.NullOr(Schema.String),
  milestone: Schema.NullOr(Milestone),
  parent: Schema.NullOr(Linked),
  /** What it waits for, as GitHub's dependencies say it. */
  blockedBy: Schema.Array(Linked),
  /** The pull requests that close it. */
  closedBy: Schema.Array(Linked),
  /** Its sub-issues, and how many are done. */
  subIssues: Schema.Struct({ total: Schema.Number, completed: Schema.Number }),
  commentsCount: Schema.Number,
  /** Who wrote its last comment; `null` without one. */
  lastCommentBy: Schema.NullOr(Schema.String),
  assignedToMe: Schema.Boolean,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  closedAt: Schema.NullOr(Schema.String),
})
export type Issue = typeof Issue.Type

/** An issue as the list shows it. */
export const IssueItem = Schema.Struct({
  issue: Issue,
  stage: IssueStageId,
  /** When a read of GitHub last gave it, epoch milliseconds. */
  fetchedAt: Schema.Number,
})
export type IssueItem = typeof IssueItem.Type

/** What the page of an issue shows. */
export const IssueDetail = Schema.Struct({
  issue: Issue,
  stage: IssueStageId,
  description: Schema.String,
  descriptionCut: Schema.Boolean,
  /** Its last comments, the oldest first; `null` when they could not be read now. */
  comments: Schema.NullOr(Schema.Array(DiscussionNote)),
  /** Earlier comments GitHub has and Daive did not read. */
  earlierComments: Schema.Number,
  workspace: WorkspaceChoice,
  /** Whether Daive may write on GitHub: the setting `allowWrites`. */
  writable: Schema.Boolean,
  readAt: Schema.Number,
})
export type IssueDetail = typeof IssueDetail.Type

/** Where the issues stand, for their page. */
export const IssuesState = Schema.TaggedUnion({
  NotConfigured: {},
  Ready: {
    items: Schema.Array(IssueItem),
    status: Schema.NullOr(DataSourceStatus),
    cut: Schema.Array(SyncCut),
    limit: Schema.NullOr(HourlyLimit),
    origin: Schema.String,
  },
})
export type IssuesState = typeof IssuesState.Type

/** What a reference is on GitHub, where issues and pull requests share their numbers. */
export const Found = Schema.Struct({ kind: Schema.Literals(["pull_request", "issue"]) })
export type Found = typeof Found.Type

/** Why a read of the plugin's RPCs failed: the core's failure of an outside service. */
export const GitHubFailed = RemoteFailed
export type GitHubFailed = RemoteFailed
