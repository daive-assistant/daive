import { DataSourceStatus, RemoteFailed, Text, WorkspaceChoice } from "@daive/sdk/contracts"
import { Schema } from "effect"

/** The plugin's id, which its routes, kinds and events are named under. */
export const PLUGIN_ID = "gitlab"

/** What GitLab says of a head pipeline, folded into what a person reads. */
export const PIPELINE_STATUSES = [
  "running",
  "pending",
  "success",
  "failed",
  "canceled",
  "manual",
  "none",
] as const
export const PipelineStatus = Schema.Literals(PIPELINE_STATUSES)
export type PipelineStatus = typeof PipelineStatus.Type

/**
 * How a merge request stands to me: I wrote it or it is assigned to me, I am one of its reviewers,
 * or it is someone else's that only a sync query brings (no stage of mine, no notice).
 */
export const Role = Schema.Literals(["mine", "review", "other"])
export type Role = typeof Role.Type

/** Every stage id, in the order of the rule table (most urgent first). */
export const STAGE_IDS = [
  "conflicts",
  "pipelineFailed",
  "threads",
  "ready",
  "inProgress",
  "awaitingReview",
  "inReview",
  "toReview",
  "reviewing",
  "approved",
] as const
export const StageId = Schema.Literals(STAGE_IDS)
export type StageId = typeof StageId.Type

/**
 * Where a merge request stands in its own life, as the list shows it: one row of the rule table
 * (`server/domain/stages.ts`), its words in the reader's language.
 */
export const StageInfo = Schema.Struct({
  id: StageId,
  label: Text,
  /** The rule in plain words: "Its latest pipeline failed". */
  rule: Text,
  tone: Schema.Literals(["ok", "warn", "danger", "neutral"]),
  /** A merge request at this stage waits for me. */
  attention: Schema.Boolean,
  /** The list's empty state for this stage. */
  empty: Text,
  /**
   * A block rather than a place in its life: it holds a merge request back whatever its stage
   * (a conflict, a failed pipeline), several at once. Offered as a filter of the stage, not a tab.
   */
  block: Schema.Boolean,
})
export type StageInfo = typeof StageInfo.Type

/** The two fixed views. */
export const VIEW_IDS = ["mine", "toReview"] as const
export const ViewId = Schema.Literals(VIEW_IDS)
export type ViewId = typeof ViewId.Type

/** A view of merge requests: a fixed one, or one I made. */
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
 * (`shared/filter.ts`), stored as `printFilter` writes it. It reads nothing of GitLab: it shows the
 * synced merge requests its filter keeps.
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

/** The kind of a merge request outside the plugin: in events, notifications and `EntityRef`s. */
export const MERGE_REQUEST_KIND = `${PLUGIN_ID}.merge_request`

/** A person of GitLab, as the rows and the page show them: name, `@username`, picture. */
export const Person = Schema.Struct({
  username: Schema.String,
  name: Schema.String,
  avatarUrl: Schema.NullOr(Schema.String),
})
export type Person = typeof Person.Type

/** What a reviewer did, as GitLab's `/reviewers` says it. */
export const REVIEW_STATES = [
  "unreviewed",
  "review_started",
  "reviewed",
  "requested_changes",
  "approved",
  "unapproved",
] as const
export const ReviewState = Schema.Literals(REVIEW_STATES)
export type ReviewState = typeof ReviewState.Type

export const Reviewer = Schema.Struct({ ...Person.fields, state: ReviewState })
export type Reviewer = typeof Reviewer.Type

/** A label with GitLab's colors (`#rrggbb`), its text color chosen by GitLab for contrast. */
export const LabelLook = Schema.Struct({
  name: Schema.String,
  color: Schema.String,
  textColor: Schema.String,
})
export type LabelLook = typeof LabelLook.Type

/**
 * What the rows and the page show beyond the stages: people with their pictures, reviewers with
 * their verdicts, labels in their colors, the size of the change. Names and labels are what
 * colleagues wrote: shown, never put in a notification.
 */
export const MergeRequestExtras = Schema.Struct({
  author: Person,
  reviewers: Schema.Array(Reviewer),
  assignees: Schema.Array(Person),
  labels: Schema.Array(LabelLook),
  /** Files changed (`changes_count`), `null` when GitLab has not counted them yet. */
  changesCount: Schema.NullOr(Schema.Number),
  /** GitLab said "1000+": there are more. */
  changesMore: Schema.Boolean,
  /** Lines added and deleted by its diff; `null` when GitLab did not give the diff. */
  diffStats: Schema.NullOr(Schema.Struct({ additions: Schema.Number, deletions: Schema.Number })),
  /** Comments written by people (not by GitLab itself). */
  userNotesCount: Schema.Number,
  createdAt: Schema.String,
})
export type MergeRequestExtras = typeof MergeRequestExtras.Type

/**
 * A merge request as Daive holds it: what the list and the stages need, read from GitLab's REST
 * answers. The title is the author's text: it is shown, never put in a notification.
 */
export const MergeRequest = Schema.Struct({
  /** GitLab's global id, stable. */
  id: Schema.String,
  iid: Schema.Number,
  /** Its project's full path (`team/api`). */
  project: Schema.String,
  projectId: Schema.Number,
  title: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["opened", "merged", "closed"]),
  sourceBranch: Schema.String,
  targetBranch: Schema.String,
  /** Its project's default branch; `null` when GitLab did not say (an empty project, no access). */
  defaultBranch: Schema.NullOr(Schema.String),
  author: Schema.String,
  authorName: Schema.String,
  labels: Schema.Array(Schema.String),
  draft: Schema.Boolean,
  hasConflicts: Schema.Boolean,
  /** GitLab's `detailed_merge_status` (`mergeable`, `checking`, `not_approved`…). */
  mergeStatus: Schema.String,
  pipeline: PipelineStatus,
  pipelineUrl: Schema.NullOr(Schema.String),
  /** The commit its head pipeline ran on (`head_pipeline.sha`), `null` with no pipeline or when GitLab does not say. */
  pipelineSha: Schema.NullOr(Schema.String),
  /** Its approval rules are met. */
  approved: Schema.Boolean,
  approvedByMe: Schema.Boolean,
  approvedBy: Schema.Array(Schema.String),
  approvalsRequired: Schema.Number,
  reviewers: Schema.Array(Schema.String),
  /** Resolvable threads, and how many of them are unresolved. */
  resolvableThreads: Schema.Number,
  unresolvedThreads: Schema.Number,
  /** A resolvable thread was started by someone who is not a service account. */
  humanThread: Schema.Boolean,
  /**
   * Resolvable threads started by someone who is neither me nor a service account: what a new
   * thread to tell is counted from.
   */
  othersThreads: Schema.Number,
  /** A thread I started is still unresolved. */
  myOpenThread: Schema.Boolean,
  role: Role,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  extras: MergeRequestExtras,
})
export type MergeRequest = typeof MergeRequest.Type

/** Where a note of a diff sits: its file and line (a removed line has its old number). */
export const NotePosition = Schema.Struct({
  path: Schema.String,
  line: Schema.NullOr(Schema.Number),
  removed: Schema.Boolean,
})
export type NotePosition = typeof NotePosition.Type

/** A note of a discussion, as the page shows it. Its body is a colleague's text. */
export const DiscussionNote = Schema.Struct({
  id: Schema.Number,
  author: Schema.NullOr(Person),
  body: Schema.String,
  createdAt: Schema.String,
  /** When it was edited after it was written; `null` otherwise. */
  editedAt: Schema.NullOr(Schema.String),
  internal: Schema.Boolean,
  url: Schema.NullOr(Schema.String),
  /** Longer than Daive shows: the rest is on GitLab. */
  cut: Schema.Boolean,
  /**
   * Written by GitLab itself (a push moved a thread's line, added commits); absent on the others.
   * Never a reply, never someone's word.
   */
  system: Schema.optionalKey(Schema.Boolean),
})
export type DiscussionNote = typeof DiscussionNote.Type

/**
 * A discussion of a merge request: a `thread` can be resolved, a `comment` is a note on its own
 * (never resolved, never counted as such), `activity` is what GitLab wrote itself (a push, a label).
 */
export const Discussion = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["thread", "comment", "activity"]),
  resolved: Schema.Boolean,
  resolvedBy: Schema.NullOr(Person),
  resolvedAt: Schema.NullOr(Schema.String),
  /** Its place on the diff; `null` on the whole merge request. */
  position: Schema.NullOr(NotePosition),
  /** The diff moved under it since. */
  outdated: Schema.Boolean,
  notes: Schema.Array(DiscussionNote),
})
export type Discussion = typeof Discussion.Type

/**
 * An approval rule of a merge request ("Backend: 1 approval of 2"), as GitLab's `/approval_state`
 * gives it: who approved, who may still.
 */
export const ApprovalRule = Schema.Struct({
  name: Schema.String,
  required: Schema.Number,
  approved: Schema.Boolean,
  approvedBy: Schema.Array(Person),
  eligible: Schema.Array(Person),
})
export type ApprovalRule = typeof ApprovalRule.Type

/** What the page says of a merge request beyond the list's row. */
export const MergeRequestFacts = Schema.Struct({
  mergeUser: Schema.NullOr(Person),
  mergedAt: Schema.NullOr(Schema.String),
  closedAt: Schema.NullOr(Schema.String),
  milestone: Schema.NullOr(
    Schema.Struct({
      title: Schema.String,
      url: Schema.NullOr(Schema.String),
      dueDate: Schema.NullOr(Schema.String),
    }),
  ),
  /** The checkboxes of its description. */
  tasks: Schema.NullOr(Schema.Struct({ count: Schema.Number, completed: Schema.Number })),
  squash: Schema.Boolean,
  removeSourceBranch: Schema.Boolean,
  autoMerge: Schema.Boolean,
  /** Why the last merge failed, as GitLab says it. */
  mergeError: Schema.NullOr(Schema.String),
  /** Commits of the target since the branch left it. */
  divergedCommits: Schema.NullOr(Schema.Number),
  /** Its source branch is in another project (a fork). */
  fork: Schema.Boolean,
  sha: Schema.NullOr(Schema.String),
  upvotes: Schema.Number,
  downvotes: Schema.Number,
  approvalsLeft: Schema.Number,
  approvedBy: Schema.Array(Person),
  /** Its approval rules; empty when the instance has none or does not say. */
  approvalRules: Schema.Array(ApprovalRule),
})
export type MergeRequestFacts = typeof MergeRequestFacts.Type

/**
 * A merge request as a list shows it: where it stands (its stage, and what blocks it), which of my
 * filters it passes, and when Daive last read it.
 */
export const MergeRequestItem = Schema.Struct({
  mergeRequest: MergeRequest,
  stage: StageId,
  /** What holds it back whatever its stage, most urgent first; none for others' merge requests. */
  blocks: Schema.Array(StageId),
  /** The ids of the filters I made that it passes. */
  filters: Schema.Array(Schema.String),
  /** When a read of GitLab last gave it, epoch milliseconds. */
  fetchedAt: Schema.Number,
})
export type MergeRequestItem = typeof MergeRequestItem.Type

/** What the merge request page shows. */
export const MergeRequestDetail = Schema.Struct({
  mergeRequest: MergeRequest,
  stage: StageId,
  blocks: Schema.Array(StageId),
  description: Schema.String,
  /** The description is longer than Daive keeps: `description` is its start. */
  descriptionCut: Schema.Boolean,
  facts: MergeRequestFacts,
  discussions: Schema.Array(Discussion),
  /** GitLab has more discussions than Daive read. */
  discussionsCut: Schema.Boolean,
  /** Which of my workspaces its project is in. */
  workspace: WorkspaceChoice,
  /** When GitLab was last read for it, epoch milliseconds. */
  readAt: Schema.Number,
})
export type MergeRequestDetail = typeof MergeRequestDetail.Type

/**
 * The merge requests of one view, as the list shows them, the latest activity first: every synced
 * merge request it keeps, so its total is their count.
 */
export const MergeRequestView = Schema.Struct({
  view: ViewInfo,
  items: Schema.Array(MergeRequestItem),
  /** How the reads of the synced merge requests go; `null` before their data source is opened. */
  status: Schema.NullOr(DataSourceStatus),
})
export type MergeRequestView = typeof MergeRequestView.Type

/**
 * A sync query GitLab gave fewer merge requests of than it holds: the list says so, never a silent
 * cut. `total` is `null` when GitLab does not say how many.
 */
export const SyncCut = Schema.Struct({
  query: Schema.String,
  read: Schema.Number,
  total: Schema.NullOr(Schema.Number),
})
export type SyncCut = typeof SyncCut.Type

/** Where the plugin stands, for the list page. */
export const GitLabState = Schema.TaggedUnion({
  /** No address or no token yet. */
  NotConfigured: {},
  Ready: {
    /** The two fixed views, then those I made, in their order. */
    views: Schema.Array(MergeRequestView),
    /** Every synced open merge request, whatever the views it is in: what a view filters. */
    synced: Schema.Array(MergeRequestItem),
    /** The sync queries GitLab gave fewer of than it holds. */
    cut: Schema.Array(SyncCut),
    /** Every stage, in the order of urgency, its rule in the words of the settings. */
    stages: Schema.Array(StageInfo),
    /** The instance's origin, to check pasted links against it. */
    origin: Schema.String,
    /** The review label, for the sentences that name it. */
    readyLabel: Schema.String,
    /** The views I made, in their order, with their filters as text. */
    customViews: Schema.Array(CustomView),
    /** The filters I made, in their order (`MergeRequestItem.filters`). */
    filters: Schema.Array(CustomFilter),
    /** My username, for `me` in a filter; `null` until a read said it. */
    me: Schema.NullOr(Schema.String),
  },
})
export type GitLabState = typeof GitLabState.Type

/** A job of a pipeline. `status` is GitLab's own (`failed`, `success`, `skipped`, `manual`…). */
export const PipelineJob = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  stage: Schema.String,
  status: Schema.String,
  allowFailure: Schema.Boolean,
  /** Started by a trigger: a child pipeline. */
  trigger: Schema.Boolean,
  /** The pipeline a trigger job started; its project `null`: the same one. */
  child: Schema.optionalKey(
    Schema.Struct({ id: Schema.Number, project: Schema.NullOr(Schema.Number) }),
  ),
  duration: Schema.NullOr(Schema.Number),
  queuedDuration: Schema.NullOr(Schema.Number),
  url: Schema.NullOr(Schema.String),
  failureReason: Schema.NullOr(Schema.String),
})
export type PipelineJob = typeof PipelineJob.Type

/** The head pipeline of a merge request and its jobs, for its Pipeline tab and the failed jobs. */
export const MergeRequestPipeline = Schema.Struct({
  pipeline: Schema.NullOr(
    Schema.Struct({
      id: Schema.Number,
      iid: Schema.NullOr(Schema.Number),
      status: PipelineStatus,
      ref: Schema.NullOr(Schema.String),
      sha: Schema.NullOr(Schema.String),
      source: Schema.NullOr(Schema.String),
      createdAt: Schema.NullOr(Schema.String),
      startedAt: Schema.NullOr(Schema.String),
      finishedAt: Schema.NullOr(Schema.String),
      duration: Schema.NullOr(Schema.Number),
      queuedDuration: Schema.NullOr(Schema.Number),
      coverage: Schema.NullOr(Schema.String),
      url: Schema.NullOr(Schema.String),
      yamlErrors: Schema.NullOr(Schema.String),
    }),
  ),
  jobs: Schema.Array(PipelineJob),
  /** It has more jobs than Daive reads. */
  truncated: Schema.Boolean,
  /** GitLab let the token read its jobs (`read_build`). */
  readable: Schema.Boolean,
})
export type MergeRequestPipeline = typeof MergeRequestPipeline.Type

/** A commit of a merge request. Its title is its author's text. */
export const MergeRequestCommit = Schema.Struct({
  sha: Schema.String,
  shortId: Schema.String,
  title: Schema.String,
  authorName: Schema.String,
  authoredAt: Schema.String,
  url: Schema.NullOr(Schema.String),
})
export type MergeRequestCommit = typeof MergeRequestCommit.Type

export const MergeRequestCommits = Schema.Struct({
  commits: Schema.Array(MergeRequestCommit),
  /** How many more GitLab has than Daive read. */
  more: Schema.Number,
})
export type MergeRequestCommits = typeof MergeRequestCommits.Type

/** Why a read of the plugin's RPCs failed: the core's failure of an outside service. */
export const GitLabFailed = RemoteFailed
export type GitLabFailed = RemoteFailed
