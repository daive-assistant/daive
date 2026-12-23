import { Schema } from "effect"
import type {
  ApprovalRule,
  Discussion,
  DiscussionNote,
  LabelLook,
  MergeRequest,
  MergeRequestCommits,
  MergeRequestExtras,
  MergeRequestFacts,
  MergeRequestPipeline,
  Person,
  PipelineJob,
  PipelineStatus,
  Reviewer,
  ReviewState,
  Role,
} from "../../shared/model.ts"
import { REVIEW_STATES } from "../../shared/model.ts"
import { parseReference, projectPathOf } from "../../shared/reference.ts"
import type { DiffRefs } from "./review.ts"

/**
 * What Daive reads of GitLab's REST answers (API v4), and how it folds them into a `MergeRequest`.
 * Only the fields used are declared; GitLab's others are ignored. Pure: the sandbox's fake GitLab
 * answers with the same shapes.
 */

const User = Schema.Struct({
  id: Schema.optionalKey(Schema.Number),
  username: Schema.String,
  name: Schema.optionalKey(Schema.String),
  avatar_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
type User = typeof User.Type

/** A label: its name, or (with `with_labels_details=true`) its name and colors. */
const Label = Schema.Union([
  Schema.String,
  Schema.Struct({
    name: Schema.String,
    color: Schema.optionalKey(Schema.NullOr(Schema.String)),
    text_color: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
])

const Pipeline = Schema.Struct({
  id: Schema.Number,
  status: Schema.String,
  web_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
  sha: Schema.optionalKey(Schema.NullOr(Schema.String)),
})

/** A merge request as `GET /merge_requests` and `GET /projects/:id/merge_requests/:iid` give it. */
export const RestMergeRequest = Schema.Struct({
  id: Schema.Number,
  iid: Schema.Number,
  project_id: Schema.Number,
  title: Schema.String,
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
  state: Schema.String,
  web_url: Schema.String,
  source_branch: Schema.String,
  target_branch: Schema.String,
  author: User,
  assignees: Schema.optionalKey(Schema.NullOr(Schema.Array(User))),
  reviewers: Schema.optionalKey(Schema.NullOr(Schema.Array(User))),
  labels: Schema.optionalKey(Schema.Array(Label)),
  draft: Schema.optionalKey(Schema.Boolean),
  work_in_progress: Schema.optionalKey(Schema.Boolean),
  has_conflicts: Schema.optionalKey(Schema.Boolean),
  detailed_merge_status: Schema.optionalKey(Schema.NullOr(Schema.String)),
  head_pipeline: Schema.optionalKey(Schema.NullOr(Pipeline)),
  references: Schema.Struct({ full: Schema.String }),
  created_at: Schema.String,
  updated_at: Schema.String,
  /** A string: "12", "1000+". */
  changes_count: Schema.optionalKey(Schema.NullOr(Schema.String)),
  user_notes_count: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  merge_user: Schema.optionalKey(Schema.NullOr(User)),
  merged_by: Schema.optionalKey(Schema.NullOr(User)),
  merged_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  closed_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  milestone: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        title: Schema.String,
        web_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
        due_date: Schema.optionalKey(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
  task_completion_status: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ count: Schema.Number, completed_count: Schema.Number })),
  ),
  squash: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  force_remove_source_branch: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  should_remove_source_branch: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  merge_when_pipeline_succeeds: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  merge_error: Schema.optionalKey(Schema.NullOr(Schema.String)),
  diverged_commits_count: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  source_project_id: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  sha: Schema.optionalKey(Schema.NullOr(Schema.String)),
  upvotes: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  downvotes: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  /** On a merge request read alone; `null` while GitLab has not computed its diff. */
  diff_refs: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        base_sha: Schema.NullOr(Schema.String),
        start_sha: Schema.NullOr(Schema.String),
        head_sha: Schema.NullOr(Schema.String),
      }),
    ),
  ),
})
export type RestMergeRequest = typeof RestMergeRequest.Type

/** The SHAs of its diff, which a comment on a line is positioned against; `null` until computed. */
export const diffRefsOf = (raw: RestMergeRequest): DiffRefs | null => {
  const refs = raw.diff_refs ?? null
  if (refs === null) return null
  const { base_sha, start_sha, head_sha } = refs
  return base_sha === null || start_sha === null || head_sha === null
    ? null
    : { baseSha: base_sha, startSha: start_sha, headSha: head_sha }
}

/** What `POST /projects/:id/merge_requests/:iid/discussions` answers: the thread and its note. */
export const RestPostedDiscussion = Schema.Struct({
  id: Schema.String,
  notes: Schema.Array(Schema.Struct({ id: Schema.Number })),
})
export type RestPostedDiscussion = typeof RestPostedDiscussion.Type

/** What a note posted alone, a reply, a draft note answer: its id. */
export const RestCreated = Schema.Struct({ id: Schema.Number })
export type RestCreated = typeof RestCreated.Type

/** What a write whose answer Daive does not read gives: an object. */
export const RestWritten = Schema.Struct({})

/** What `POST /projects/:id/jobs/:job/play` answers: the job, started; `…/retry`: the new one. */
export const RestPlayedJob = Schema.Struct({
  id: Schema.Number,
  status: Schema.String,
  web_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type RestPlayedJob = typeof RestPlayedJob.Type

/** `GET /projects/:id/labels`: the labels of a project and of its groups. */
export const RestLabels = Schema.Array(Schema.Struct({ name: Schema.String }))

/** `GET /users?username=`: the user of that name, or none. */
export const RestUsers = Schema.Array(Schema.Struct({ id: Schema.Number, username: Schema.String }))

export const RestMergeRequests = Schema.Array(RestMergeRequest)

/** `/projects/:id`, for its default branch (`null` in a project without a commit). */
export const RestProject = Schema.Struct({
  id: Schema.Number,
  default_branch: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type RestProject = typeof RestProject.Type

/** `GET /projects/:id/merge_requests/:iid/approvals`. */
export const RestApprovals = Schema.Struct({
  approved: Schema.optionalKey(Schema.Boolean),
  approvals_required: Schema.optionalKey(Schema.Number),
  approvals_left: Schema.optionalKey(Schema.Number),
  approved_by: Schema.optionalKey(Schema.Array(Schema.Struct({ user: User }))),
})
export type RestApprovals = typeof RestApprovals.Type

/** `GET /projects/:id/merge_requests/:iid/approval_state`: its rules, who approved, who may. */
export const RestApprovalState = Schema.Struct({
  rules: Schema.optionalKey(
    Schema.NullOr(
      Schema.Array(
        Schema.Struct({
          name: Schema.String,
          rule_type: Schema.optionalKey(Schema.NullOr(Schema.String)),
          approvals_required: Schema.optionalKey(Schema.NullOr(Schema.Number)),
          approved: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
          approved_by: Schema.optionalKey(Schema.NullOr(Schema.Array(User))),
          eligible_approvers: Schema.optionalKey(Schema.NullOr(Schema.Array(User))),
        }),
      ),
    ),
  ),
})
export type RestApprovalState = typeof RestApprovalState.Type

/** The rules of an approval state that ask for an approval, as the page shows them. */
export const approvalRulesOf = (state: RestApprovalState | null): ReadonlyArray<ApprovalRule> =>
  (state?.rules ?? [])
    .filter((rule) => (rule.approvals_required ?? 0) > 0)
    .map((rule) => {
      const approvedBy = (rule.approved_by ?? []).map(personOf)
      const required = rule.approvals_required ?? 0
      return {
        name: rule.name,
        required,
        approved: rule.approved ?? approvedBy.length >= required,
        approvedBy,
        eligible: (rule.eligible_approvers ?? []).map(personOf),
      }
    })

/**
 * `GET /projects/:id/merge_requests/:iid/diffs`: a file's diff, without its header lines. GitLab
 * leaves out the one of a file past its limits (`collapsed`, `too_large`).
 */
export const RestDiffs = Schema.Array(
  Schema.Struct({
    old_path: Schema.String,
    new_path: Schema.String,
    a_mode: Schema.optionalKey(Schema.NullOr(Schema.String)),
    b_mode: Schema.optionalKey(Schema.NullOr(Schema.String)),
    new_file: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
    renamed_file: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
    deleted_file: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
    collapsed: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
    too_large: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
    diff: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
)
export type RestDiffs = typeof RestDiffs.Type

/** The lines a diff adds and deletes, as GitLab's "+120 −30". */
export const diffStatsOf = (
  diffs: ReadonlyArray<Pick<RestDiffs[number], "diff">>,
): { readonly additions: number; readonly deletions: number } => {
  let additions = 0
  let deletions = 0
  for (const file of diffs) {
    for (const line of (file.diff ?? "").split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++ ")) additions += 1
      else if (line.startsWith("-") && !line.startsWith("--- ")) deletions += 1
    }
  }
  return { additions, deletions }
}

const Position = Schema.Struct({
  new_path: Schema.optionalKey(Schema.NullOr(Schema.String)),
  new_line: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  old_path: Schema.optionalKey(Schema.NullOr(Schema.String)),
  old_line: Schema.optionalKey(Schema.NullOr(Schema.Number)),
})

const Note = Schema.Struct({
  id: Schema.Number,
  author: User,
  body: Schema.String,
  created_at: Schema.String,
  updated_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  system: Schema.optionalKey(Schema.Boolean),
  resolvable: Schema.optionalKey(Schema.Boolean),
  resolved: Schema.optionalKey(Schema.Boolean),
  resolved_by: Schema.optionalKey(Schema.NullOr(User)),
  resolved_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  internal: Schema.optionalKey(Schema.Boolean),
  confidential: Schema.optionalKey(Schema.Boolean),
  position: Schema.optionalKey(Schema.NullOr(Position)),
})

/** `GET /projects/:id/merge_requests/:iid/discussions/:discussion`. */
export const RestDiscussion = Schema.Struct({
  id: Schema.String,
  individual_note: Schema.optionalKey(Schema.Boolean),
  notes: Schema.Array(Note),
})
export type RestDiscussion = typeof RestDiscussion.Type

/** `GET /projects/:id/merge_requests/:iid/discussions`. */
export const RestDiscussions = Schema.Array(RestDiscussion)
export type RestDiscussions = typeof RestDiscussions.Type

/** `GET /user`. */
export const RestUser = Schema.Struct({
  id: Schema.Number,
  username: Schema.String,
  name: Schema.optionalKey(Schema.String),
})

/** `GET /version`. */
export const RestVersion = Schema.Struct({ version: Schema.String })

/** `GET /personal_access_tokens/self`. */
export const RestToken = Schema.Struct({
  scopes: Schema.Array(Schema.String),
  expires_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type RestToken = typeof RestToken.Type

/** `GET /projects/:id/pipelines/:pipeline/jobs`, and `…/bridges`: its trigger jobs. */
export const RestJobs = Schema.Array(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Number),
    name: Schema.String,
    stage: Schema.String,
    status: Schema.String,
    web_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
    allow_failure: Schema.optionalKey(Schema.Boolean),
    duration: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    queued_duration: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    failure_reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
    /** On a trigger job alone: the pipeline it started, `null` until it did. */
    downstream_pipeline: Schema.optionalKey(
      Schema.NullOr(
        Schema.Struct({
          id: Schema.Number,
          project_id: Schema.optionalKey(Schema.NullOr(Schema.Number)),
        }),
      ),
    ),
  }),
)
export type RestJobs = typeof RestJobs.Type

/** `GET /projects/:id/merge_requests/:iid/reviewers`. */
export const RestReviewers = Schema.Array(
  Schema.Struct({ user: User, state: Schema.optionalKey(Schema.NullOr(Schema.String)) }),
)
export type RestReviewers = typeof RestReviewers.Type

/** `GET /projects/:id/pipelines/:pipeline`. */
export const RestPipeline = Schema.Struct({
  id: Schema.Number,
  iid: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  status: Schema.String,
  ref: Schema.optionalKey(Schema.NullOr(Schema.String)),
  sha: Schema.optionalKey(Schema.NullOr(Schema.String)),
  source: Schema.optionalKey(Schema.NullOr(Schema.String)),
  created_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  started_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  finished_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  duration: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  queued_duration: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  coverage: Schema.optionalKey(Schema.NullOr(Schema.String)),
  web_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
  yaml_errors: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type RestPipeline = typeof RestPipeline.Type

/** `GET /projects/:id/merge_requests/:iid/commits`. */
export const RestCommits = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    short_id: Schema.String,
    title: Schema.String,
    author_name: Schema.optionalKey(Schema.NullOr(Schema.String)),
    authored_date: Schema.optionalKey(Schema.NullOr(Schema.String)),
    created_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    web_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
)
export type RestCommits = typeof RestCommits.Type

/** GitLab's pipeline statuses, folded into the seven a person reads. */
export const pipelineStatusOf = (status: string | null | undefined): PipelineStatus => {
  switch (status) {
    case "running":
      return "running"
    case "created":
    case "waiting_for_resource":
    case "preparing":
    case "pending":
    case "scheduled":
      return "pending"
    case "success":
      return "success"
    case "failed":
      return "failed"
    case "canceled":
    case "skipped":
      return "canceled"
    case "manual":
      return "manual"
    default:
      return "none"
  }
}

/** The project of a merge request, from its full reference (`team/api!42`). */
export const projectOf = (raw: RestMergeRequest): string | null => {
  const reference = parseReference(raw.references.full)
  return reference === null || reference.iid !== raw.iid ? null : projectPathOf(reference.project)
}

/** A person as the page shows them. */
export const personOf = (user: User): Person => ({
  username: user.username,
  name: user.name ?? user.username,
  avatarUrl: user.avatar_url ?? null,
})

/** The names of its labels, whether GitLab gave their details or not. */
export const labelNamesOf = (raw: RestMergeRequest): ReadonlyArray<string> =>
  (raw.labels ?? []).map((label) => (typeof label === "string" ? label : label.name))

const HEX = /^#[0-9a-fA-F]{3,8}$/

/** Labels in GitLab's colors; a color that is not one (`""`) leaves the theme's neutral chip. */
export const labelsOf = (raw: RestMergeRequest): ReadonlyArray<LabelLook> =>
  (raw.labels ?? []).map((label) =>
    typeof label === "string"
      ? { name: label, color: "", textColor: "" }
      : {
          name: label.name,
          color: HEX.test(label.color ?? "") ? (label.color ?? "") : "",
          textColor: HEX.test(label.text_color ?? "") ? (label.text_color ?? "") : "",
        },
  )

const reviewStateOf = (state: string | null | undefined): ReviewState | null =>
  REVIEW_STATES.find((one) => one === state) ?? null

/**
 * The reviewers and their verdicts: `/reviewers` when the instance has it; else approved for
 * those who approved, waiting for the others.
 */
export const reviewersOf = (
  raw: RestMergeRequest,
  reviewers: RestReviewers | null,
  approvedBy: ReadonlyArray<string>,
): ReadonlyArray<Reviewer> => {
  const said = new Map((reviewers ?? []).map((one) => [one.user.username, one]))
  return (raw.reviewers ?? []).map((user) => {
    const state =
      reviewStateOf(said.get(user.username)?.state) ??
      (approvedBy.includes(user.username) ? "approved" : "unreviewed")
    return { ...personOf(said.get(user.username)?.user ?? user), state }
  })
}

const changesOf = (raw: RestMergeRequest) => {
  const text = raw.changes_count ?? null
  const count = text === null ? Number.NaN : Number.parseInt(text, 10)
  return {
    changesCount: Number.isFinite(count) ? count : null,
    changesMore: text?.endsWith("+") ?? false,
  }
}

export const extrasOf = (
  raw: RestMergeRequest,
  reviewers: RestReviewers | null,
  approvedBy: ReadonlyArray<string>,
  diffStats: MergeRequestExtras["diffStats"] = null,
): MergeRequestExtras => ({
  author: personOf(raw.author),
  reviewers: reviewersOf(raw, reviewers, approvedBy),
  assignees: (raw.assignees ?? []).map(personOf),
  labels: labelsOf(raw),
  ...changesOf(raw),
  diffStats,
  userNotesCount: raw.user_notes_count ?? 0,
  createdAt: raw.created_at,
})

/** What the page says beyond the row. */
export const factsOf = (
  raw: RestMergeRequest,
  approvals: RestApprovals | null,
  approvalState: RestApprovalState | null = null,
): MergeRequestFacts => {
  const merger = raw.merge_user ?? raw.merged_by ?? null
  const tasks = raw.task_completion_status ?? null
  return {
    mergeUser: merger === null ? null : personOf(merger),
    mergedAt: raw.merged_at ?? null,
    closedAt: raw.closed_at ?? null,
    milestone:
      raw.milestone === undefined || raw.milestone === null
        ? null
        : {
            title: raw.milestone.title,
            url: raw.milestone.web_url ?? null,
            dueDate: raw.milestone.due_date ?? null,
          },
    tasks:
      tasks === null || tasks.count === 0
        ? null
        : { count: tasks.count, completed: tasks.completed_count },
    squash: raw.squash ?? false,
    removeSourceBranch: raw.force_remove_source_branch ?? raw.should_remove_source_branch ?? false,
    autoMerge: raw.merge_when_pipeline_succeeds ?? false,
    mergeError: raw.merge_error ?? null,
    divergedCommits: raw.diverged_commits_count ?? null,
    fork:
      raw.source_project_id !== undefined &&
      raw.source_project_id !== null &&
      raw.source_project_id !== raw.project_id,
    sha: raw.sha ?? null,
    upvotes: raw.upvotes ?? 0,
    downvotes: raw.downvotes ?? 0,
    approvalsLeft: approvals?.approvals_left ?? 0,
    approvedBy: (approvals?.approved_by ?? []).map((one) => personOf(one.user)),
    approvalRules: approvalRulesOf(approvalState),
  }
}

/** A note longer than this is cut: the rest is on GitLab. */
export const NOTE_LIMIT = 20_000

/**
 * The discussions of a merge request for its page: threads (resolvable), comments (a note on its
 * own, never counted as resolved) and GitLab's own activity, in GitLab's order.
 */
export const discussionsOf = (
  discussions: RestDiscussions,
  mrUrl: string,
): ReadonlyArray<Discussion> =>
  discussions.flatMap((discussion): ReadonlyArray<Discussion> => {
    const [first] = discussion.notes
    if (first === undefined) return []
    const system = discussion.notes.every((note) => note.system === true)
    const resolvable = isResolvable(discussion)
    const resolved = resolvable && isResolved(discussion)
    const resolver = discussion.notes.find((note) => note.resolved_by != null)
    const position = first.position ?? null
    const path = position?.new_path ?? position?.old_path ?? null
    const removed = position !== null && position.new_line == null && position.old_line != null
    const notes = discussion.notes.map(
      (note): DiscussionNote => ({
        id: note.id,
        author: personOf(note.author),
        body: note.body.length > NOTE_LIMIT ? note.body.slice(0, NOTE_LIMIT) : note.body,
        createdAt: note.created_at,
        editedAt:
          note.updated_at !== undefined &&
          note.updated_at !== null &&
          note.system !== true &&
          note.updated_at !== note.created_at &&
          Date.parse(note.updated_at) - Date.parse(note.created_at) > 60_000
            ? note.updated_at
            : null,
        internal: note.internal === true || note.confidential === true,
        url: `${mrUrl}#note_${note.id}`,
        cut: note.body.length > NOTE_LIMIT,
        ...(note.system === true ? { system: true } : {}),
      }),
    )
    return [
      {
        id: discussion.id,
        kind: system ? "activity" : resolvable ? "thread" : "comment",
        resolved,
        resolvedBy:
          resolved && resolver?.resolved_by != null ? personOf(resolver.resolved_by) : null,
        resolvedAt: resolved ? (resolver?.resolved_at ?? null) : null,
        position:
          path === null
            ? null
            : {
                path,
                line: removed ? (position?.old_line ?? null) : (position?.new_line ?? null),
                removed,
              },
        outdated: false,
        notes,
      },
    ]
  })

/** The head pipeline and its jobs, for the Pipeline tab. */
export const pipelineOf = (
  pipeline: RestPipeline | null,
  jobs: { readonly items: RestJobs; readonly truncated: boolean } | null,
): MergeRequestPipeline => ({
  pipeline:
    pipeline === null
      ? null
      : {
          id: pipeline.id,
          iid: pipeline.iid ?? null,
          status: pipelineStatusOf(pipeline.status),
          ref: pipeline.ref ?? null,
          sha: pipeline.sha ?? null,
          source: pipeline.source ?? null,
          createdAt: pipeline.created_at ?? null,
          startedAt: pipeline.started_at ?? null,
          finishedAt: pipeline.finished_at ?? null,
          duration: pipeline.duration ?? null,
          queuedDuration: pipeline.queued_duration ?? null,
          coverage: pipeline.coverage ?? null,
          url: pipeline.web_url ?? null,
          yamlErrors: pipeline.yaml_errors ?? null,
        },
  jobs: (jobs?.items ?? []).map(
    (job, index): PipelineJob => ({
      id: job.id ?? index,
      name: job.name,
      stage: job.stage,
      status: job.status,
      allowFailure: job.allow_failure ?? false,
      trigger: job.downstream_pipeline !== undefined,
      ...(job.downstream_pipeline == null
        ? {}
        : {
            child: {
              id: job.downstream_pipeline.id,
              project: job.downstream_pipeline.project_id ?? null,
            },
          }),
      duration: job.duration ?? null,
      queuedDuration: job.queued_duration ?? null,
      url: job.web_url ?? null,
      failureReason: job.failure_reason ?? null,
    }),
  ),
  truncated: jobs?.truncated ?? false,
  readable: jobs !== null || pipeline === null,
})

/** The commits of a merge request, newest first, as GitLab gives them. */
export const commitsOf = (commits: {
  readonly items: RestCommits
  readonly total: number | null
}): MergeRequestCommits => ({
  commits: commits.items.map((commit) => ({
    sha: commit.id,
    shortId: commit.short_id,
    title: commit.title,
    authorName: commit.author_name ?? "",
    authoredAt: commit.authored_date ?? commit.created_at ?? "",
    url: commit.web_url ?? null,
  })),
  more: Math.max(0, (commits.total ?? commits.items.length) - commits.items.length),
})

/** A service account, by the start of its name (`sa_`). */
export const isServiceAccount = (username: string, prefixes: ReadonlyArray<string>): boolean =>
  prefixes.some((prefix) => prefix !== "" && username.startsWith(prefix))

/** What the threads of a merge request say for its stage. */
export interface ThreadFacts {
  readonly resolvable: number
  /** Those started by someone who is neither me nor a service account. */
  readonly fromOthers: number
  readonly unresolved: number
  readonly human: boolean
  readonly mineOpen: boolean
}

const firstNote = (discussion: RestDiscussion) =>
  discussion.notes.find((note) => note.system !== true)

/** Whether a thread can be resolved: one of its notes can. */
export const isResolvable = (discussion: RestDiscussion) =>
  discussion.notes.some((note) => note.resolvable === true)

const isResolved = (discussion: RestDiscussion) =>
  discussion.notes.every((note) => note.resolvable !== true || note.resolved === true)

export const threadFactsOf = (
  discussions: RestDiscussions,
  me: string,
  serviceAccounts: ReadonlyArray<string>,
): ThreadFacts => {
  let resolvable = 0
  let fromOthers = 0
  let unresolved = 0
  let human = false
  let mineOpen = false
  for (const discussion of discussions) {
    if (!isResolvable(discussion)) continue
    resolvable += 1
    const author = firstNote(discussion)?.author.username ?? ""
    if (!isServiceAccount(author, serviceAccounts)) {
      human = true
      if (author !== me) fromOthers += 1
    }
    if (!isResolved(discussion)) {
      unresolved += 1
      if (author === me) mineOpen = true
    }
  }
  return { resolvable, fromOthers, unresolved, human, mineOpen }
}

const stateOf = (state: string): MergeRequest["state"] =>
  state === "merged" ? "merged" : state === "closed" || state === "locked" ? "closed" : "opened"

/**
 * How a merge request stands to `me`: mine (author or assignee), to review (I am one of its
 * reviewers), or someone else's that a sync query brings. Read from the merge request alone, never
 * from the query that brought it: an instance that does not say its reviewers makes none mine to
 * review.
 */
export const roleOf = (raw: RestMergeRequest, me: string): Role =>
  raw.author.username === me || (raw.assignees ?? []).some((user) => user.username === me)
    ? "mine"
    : (raw.reviewers ?? []).some((user) => user.username === me)
      ? "review"
      : "other"

/**
 * A merge request from what GitLab says of it, its approvals and its threads; `null` when its
 * reference cannot be read (never shown rather than shown wrong).
 */
export const mergeRequestOf = (input: {
  readonly raw: RestMergeRequest
  readonly approvals: RestApprovals | null
  readonly threads: ThreadFacts
  readonly me: string
  /** `/reviewers`, `null` when the instance does not have it. */
  readonly reviewers?: RestReviewers | null
  /** The lines its diff adds and deletes, `null` when unread. */
  readonly diffStats?: MergeRequestExtras["diffStats"]
  /** Its project's default branch, `null` when unread. */
  readonly defaultBranch?: string | null
}): MergeRequest | null => {
  const { raw, approvals, threads, me } = input
  const project = projectOf(raw)
  if (project === null) return null
  const approvedBy = (approvals?.approved_by ?? []).map((one) => one.user.username)
  const pipeline = raw.head_pipeline ?? null
  return {
    id: String(raw.id),
    iid: raw.iid,
    project,
    projectId: raw.project_id,
    title: raw.title,
    url: raw.web_url,
    state: stateOf(raw.state),
    sourceBranch: raw.source_branch,
    targetBranch: raw.target_branch,
    defaultBranch: input.defaultBranch ?? null,
    author: raw.author.username,
    authorName: raw.author.name ?? raw.author.username,
    labels: labelNamesOf(raw),
    draft: raw.draft ?? raw.work_in_progress ?? false,
    hasConflicts: raw.has_conflicts ?? false,
    mergeStatus: raw.detailed_merge_status ?? "unchecked",
    pipeline: pipelineStatusOf(pipeline?.status),
    pipelineUrl: pipeline?.web_url ?? null,
    pipelineSha: pipeline?.sha ?? null,
    approved: approvals?.approved ?? (approvals?.approvals_left ?? 1) === 0,
    approvedByMe: approvedBy.includes(me),
    approvedBy,
    approvalsRequired: approvals?.approvals_required ?? 0,
    reviewers: (raw.reviewers ?? []).map((user) => user.username),
    resolvableThreads: threads.resolvable,
    unresolvedThreads: threads.unresolved,
    humanThread: threads.human,
    othersThreads: threads.fromOthers,
    myOpenThread: threads.mineOpen,
    role: roleOf(raw, me),
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    extras: extrasOf(raw, input.reviewers ?? null, approvedBy, input.diffStats ?? null),
  }
}

/** The id of the head pipeline, to read its jobs. */
export const headPipelineIdOf = (raw: RestMergeRequest): number | null =>
  raw.head_pipeline?.id ?? null
