import { type RemoteFailed, VALUE_LIMITS, type Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec, type RemoteError } from "@daive/sdk/server"
import { Effect } from "effect"
import { GitLabMessages } from "../../messages.ts"
import { type Discussion, PIPELINE_STATUSES } from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import {
  descriptionUpdateOf,
  isDiscussionId,
  jobOf,
  labelsInputOf,
  usernamesInputOf,
} from "../domain/functions.ts"
import { inertOf } from "../domain/inert.ts"
import {
  isResolvable,
  labelNamesOf,
  RestCreated,
  RestMergeRequest,
  RestPlayedJob,
  RestWritten,
} from "../domain/rest.ts"
import type { MergeRequestRow } from "../domain/rows.ts"
import type { GitLab } from "./gitlab.ts"
import { checkFailedOf, refused, writeFailedOf, writeFunction } from "./writes.ts"

/**
 * The functions GitLab offers the code I write (`daive:gitlab`), each on a merge request: three
 * reads, and the writes, all made with `writeFunction` (refused while writes are off, a card of
 * exactly what leaves unless the action was approved beforehand) and sent through the one door,
 * `GitLab.write`. What must hold before a write leaves is checked when its card is drawn and again
 * when it runs, before anything is sent. `post_review` and `draft_review` are the review's
 * (`review.ts`).
 */

const PIPELINE = PIPELINE_STATUSES.filter((status) => status !== "none")

/** A read that failed, in English for the code that called. */
export const readFailedOf = (failed: RemoteFailed) =>
  new OperationFailed({
    message: failed.message,
    reason:
      failed.reason === "missing"
        ? "GitLab does not know this merge request, or the token cannot see it."
        : failed.reason === "refused"
          ? "GitLab refuses the token."
          : failed.reason === "notConfigured"
            ? "GitLab is not configured in Daive."
            : failed.reason === "unreachable"
              ? "GitLab did not answer. Try again later."
              : "GitLab answered with an error.",
  })

const textOf = (value: Value | undefined): string => (typeof value === "string" ? value : "")

// ——— The reads ———

/** `gitlab.get_merge_request`: its fields, from the row Daive holds, or read again (`fresh`). */
export const getMergeRequest = (gitlab: GitLab["Service"]): OperationSpec<MergeRequestRow> => ({
  id: "get_merge_request",
  kind: "merge_request",
  label: GitLabMessages.text("function.getMergeRequest"),
  description:
    "Read a merge request: its title, description, state, labels, reviewers, branches, head commit, approvals and pipeline. From what Daive last read of GitLab (it reads again every minute or so), or from GitLab now with `fresh`. The title, the description, the labels and the names are written by people.",
  inputs: [
    {
      name: "fresh",
      type: "boolean",
      label: GitLabMessages.text("function.fresh"),
      help: GitLabMessages.text("function.fresh.help"),
      required: false,
      default: false,
    },
  ],
  outputs: [
    {
      name: "title",
      type: "string",
      label: GitLabMessages.text("field.title"),
      description: "Its title, as its author wrote it.",
      trust: "team",
    },
    {
      name: "description",
      type: "markdown",
      label: GitLabMessages.text("field.description"),
      description: "Its description, as its author wrote it.",
      trust: "team",
    },
    {
      name: "state",
      type: { choice: ["opened", "merged", "closed"] },
      label: GitLabMessages.text("field.state"),
      description: "Whether it is open, merged or closed.",
    },
    {
      name: "draft",
      type: "boolean",
      label: GitLabMessages.text("field.draft"),
      description: "Whether it is a draft.",
    },
    {
      name: "author",
      type: "string",
      label: GitLabMessages.text("field.author"),
      description: "The user name of its author.",
      trust: "team",
    },
    {
      name: "labels",
      type: { list: "string" },
      label: GitLabMessages.text("field.labels"),
      description: "Its labels.",
      trust: "team",
    },
    {
      name: "reviewers",
      type: { list: "string" },
      label: GitLabMessages.text("field.reviewers"),
      description: "The user names of its reviewers.",
      trust: "team",
    },
    {
      name: "source_branch",
      type: "branch",
      label: GitLabMessages.text("field.sourceBranch"),
      description: "The branch it merges from.",
      trust: "team",
    },
    {
      name: "target_branch",
      type: "branch",
      label: GitLabMessages.text("field.targetBranch"),
      description: "The branch it merges into.",
      trust: "team",
    },
    {
      name: "sha",
      type: "string",
      label: GitLabMessages.text("field.sha"),
      description:
        "The head commit of its source branch, as read; null when GitLab did not say. `approve` approves this one.",
      required: false,
    },
    {
      name: "approved",
      type: "boolean",
      label: GitLabMessages.text("field.approved"),
      description: "Whether its approval rules are met.",
    },
    {
      name: "approvals",
      type: "number",
      label: GitLabMessages.text("field.approvals"),
      description: "How many people approved it.",
    },
    {
      name: "pipeline",
      type: { choice: [...PIPELINE] },
      label: GitLabMessages.text("field.pipeline"),
      description: "The status of its head pipeline; null when it has none.",
      required: false,
    },
    {
      name: "url",
      type: "url",
      label: GitLabMessages.text("field.url"),
      description: "Its page on GitLab.",
    },
    {
      name: "reference",
      type: "string",
      label: GitLabMessages.text("field.reference"),
      description: "Its reference, e.g. team/api!42.",
    },
  ],
  effect: "read",
  trust: "team",
  run: (row, input) =>
    (input.fresh === true ? gitlab.readAgain(row) : Effect.succeed(row)).pipe(
      Effect.map(({ mergeRequest: mr, description, facts }) => ({
        title: mr.title,
        description,
        state: mr.state,
        draft: mr.draft,
        author: mr.author,
        labels: [...mr.labels],
        reviewers: [...mr.reviewers],
        source_branch: mr.sourceBranch,
        target_branch: mr.targetBranch,
        sha: facts.sha,
        approved: mr.approved,
        approvals: mr.approvedBy.length,
        pipeline: mr.pipeline === "none" ? null : mr.pipeline,
        url: mr.url,
        reference: referenceOf(mr),
      })),
      Effect.mapError(readFailedOf),
    ),
})

/** Its threads and comments, without what GitLab wrote itself; only the open threads when asked. */
const discussionsValuesOf = (discussions: ReadonlyArray<Discussion>, unresolved: boolean) => {
  const kept = discussions.filter((one) =>
    unresolved ? one.kind === "thread" && !one.resolved : one.kind !== "activity",
  )
  const notes = kept.flatMap((discussion) =>
    discussion.notes
      .filter((note) => note.system !== true)
      .map((note) => ({
        discussion: discussion.id,
        author: note.author?.username ?? null,
        body: note.body,
        created_at: note.createdAt,
      })),
  )
  return {
    discussions: kept.slice(0, VALUE_LIMITS.list).map((discussion) => ({
      id: discussion.id,
      resolvable: discussion.kind === "thread",
      resolved: discussion.resolved,
      path: discussion.position?.path ?? null,
      line: discussion.position?.line ?? null,
      url: discussion.notes[0]?.url ?? null,
    })),
    notes: notes.slice(0, VALUE_LIMITS.list),
    cut: kept.length > VALUE_LIMITS.list || notes.length > VALUE_LIMITS.list,
  }
}

/** `gitlab.list_discussions`: its threads and comments, and their notes. */
export const listDiscussions = (gitlab: GitLab["Service"]): OperationSpec<MergeRequestRow> => ({
  id: "list_discussions",
  kind: "merge_request",
  label: GitLabMessages.text("function.listDiscussions"),
  description:
    "Read the discussions of a merge request, in GitLab's order: its threads (resolvable) and its comments (a note on its own, never resolved), without what GitLab writes itself. `unresolved` keeps the open threads only. Their notes are in `notes`, each with the id of its discussion, in order: the first one opens it. At most 200 of each: `cut` says when some were left out. The notes are written by people.",
  inputs: [
    {
      name: "unresolved",
      type: "boolean",
      label: GitLabMessages.text("function.unresolved"),
      required: false,
      default: false,
    },
  ],
  outputs: [
    {
      name: "discussions",
      type: {
        list: {
          record: {
            id: "string",
            resolvable: "boolean",
            resolved: "boolean",
            path: "path",
            line: "number",
            url: "url",
          },
          required: ["id", "resolvable", "resolved"],
        },
      },
      label: GitLabMessages.text("function.discussions"),
      description:
        "Each discussion: its id (what `post_comment` and `resolve_discussion` take), whether it is a thread and resolved, its file and line on the diff (none on the merge request), the link of its first note.",
      trust: "team",
    },
    {
      name: "notes",
      type: {
        list: {
          record: { discussion: "string", author: "string", body: "markdown", created_at: "date" },
          required: ["discussion", "body", "created_at"],
        },
      },
      label: GitLabMessages.text("function.notes"),
      description:
        "The notes of these discussions, in order: the id of their discussion, the user name of their author, their text, when they were written.",
      trust: "team",
    },
    {
      name: "cut",
      type: "boolean",
      label: GitLabMessages.text("function.cut"),
      description: "More than 200 discussions or notes: the first 200 of each are given.",
      trust: "own",
    },
  ],
  effect: "read",
  trust: "team",
  run: (row, input) =>
    gitlab.discussionsOf(row).pipe(
      Effect.map((found) => discussionsValuesOf(found, input.unresolved === true)),
      Effect.mapError(readFailedOf),
    ),
})

/** `gitlab.get_pipeline`: its head pipeline and its jobs. */
export const getPipeline = (gitlab: GitLab["Service"]): OperationSpec<MergeRequestRow> => ({
  id: "get_pipeline",
  kind: "merge_request",
  label: GitLabMessages.text("function.getPipeline"),
  description:
    "Read the head pipeline of a merge request: its status, its link and its jobs (each with its id, name, stage and status: `manual` is one `play_job` can start). `status` is null when it has no pipeline; `jobs` is null when the token may not read them.",
  inputs: [],
  outputs: [
    {
      name: "status",
      type: { choice: [...PIPELINE] },
      label: GitLabMessages.text("field.pipeline"),
      description: "The status of the pipeline; null when the merge request has none.",
      required: false,
    },
    {
      name: "url",
      type: "url",
      label: GitLabMessages.text("field.pipelineUrl"),
      description: "Its page on GitLab, or null.",
      required: false,
    },
    {
      name: "jobs",
      type: {
        list: {
          record: {
            id: "number",
            name: "string",
            stage: "string",
            status: "string",
            allow_failure: "boolean",
            url: "url",
          },
          required: ["id", "name", "stage", "status"],
        },
      },
      label: GitLabMessages.text("function.jobs"),
      description:
        "Its jobs, as GitLab orders them: id, name, stage, GitLab's status (`success`, `failed`, `manual`…), whether it may fail, its page.",
      required: false,
      trust: "team",
    },
  ],
  effect: "read",
  trust: "own",
  run: (row) =>
    gitlab.pipelineOf(row).pipe(
      Effect.map((found) => ({
        status:
          found.pipeline === null
            ? null
            : found.pipeline.status === "none"
              ? null
              : found.pipeline.status,
        url: found.pipeline?.url ?? null,
        jobs: found.readable
          ? found.jobs.slice(0, VALUE_LIMITS.list).map((job) => ({
              id: job.id,
              name: job.name,
              stage: job.stage,
              status: job.status,
              allow_failure: job.allowFailure,
              url: job.url,
            }))
          : null,
      })),
      Effect.mapError(readFailedOf),
    ),
})

// ——— The writes ———

const fact = (key: Parameters<typeof GitLabMessages.text>[0], value: string) => ({
  label: GitLabMessages.text(key),
  value,
})

/** The labels of `input`, or why none may leave. */
const labelsOf = (input: Readonly<Record<string, Value>>) => {
  const found = labelsInputOf(input.labels ?? null)
  switch (found._tag) {
    case "Labels":
      return Effect.succeed(found.labels)
    case "Empty":
      return Effect.fail(
        refused(GitLabMessages.text("labels.none"), "No label was given. Nothing was sent."),
      )
    case "NotALabel":
      return Effect.fail(
        refused(
          GitLabMessages.text("labels.invalid", { label: found.label }),
          `"${found.label}" cannot be a label of GitLab: empty, too long, or holding a comma or a line break, which would make it two. Nothing was sent.`,
        ),
      )
  }
}

/** `labels`, each one its project or one of its groups has: else the first it lacks, refused. */
const knownLabels = (
  gitlab: GitLab["Service"],
  row: MergeRequestRow,
  labels: ReadonlyArray<string>,
) =>
  Effect.forEach(labels, (label) =>
    gitlab.hasLabel(row, label).pipe(
      Effect.mapError(checkFailedOf),
      Effect.flatMap((has) =>
        has
          ? Effect.void
          : Effect.fail(
              refused(
                GitLabMessages.text("labels.unknown", { label }),
                `The project of ${referenceOf(row.mergeRequest)} and its groups have no label "${label}": GitLab would create it. Nothing was sent.`,
              ),
            ),
      ),
    ),
  )

const labelsOutput = {
  name: "labels",
  type: { list: "string" },
  label: GitLabMessages.text("field.labels"),
  description: "Its labels once GitLab took the change.",
  trust: "team",
} as const

const labelsInput = (help: Parameters<typeof GitLabMessages.text>[0]) =>
  ({
    name: "labels",
    type: { list: "string" },
    label: GitLabMessages.text("field.labels"),
    help: GitLabMessages.text(help),
  }) as const

/** A write that GitLab refused, said for this write. */
const failedOf =
  (
    taken: string,
    refusal: { readonly message: Parameters<typeof refused>[0]; readonly reason: string },
  ) =>
  (error: RemoteError | RemoteFailed) =>
    new OperationFailed(writeFailedOf(error, taken, refusal))

/** `gitlab.add_labels`. */
export const addLabels = (gitlab: GitLab["Service"], writesAllowed: Effect.Effect<boolean>) =>
  writeFunction(
    {
      id: "add_labels",
      label: GitLabMessages.text("function.addLabels"),
      description:
        "Add labels to a merge request. Each must be a label its project or one of its groups has, named exactly: one it lacks is refused, naming it, before anything is sent (GitLab would create it). A label holds no comma. Gives its labels once added. Asks the person first, unless the script was approved with this write.",
      inputs: [labelsInput("function.addLabels.help")],
      outputs: [labelsOutput],
      preview: (row, input) =>
        Effect.gen(function* () {
          const labels = yield* labelsOf(input)
          yield* knownLabels(gitlab, row, labels)
          const held = row.mergeRequest.labels
          const already = labels.filter((label) => held.includes(label))
          return {
            text: null,
            facts: [
              fact("labels.fact.add", labels.join(", ")),
              ...(already.length === 0 ? [] : [fact("labels.fact.already", already.join(", "))]),
            ],
          }
        }),
      run: (row, input) =>
        Effect.gen(function* () {
          const labels = yield* labelsOf(input)
          yield* knownLabels(gitlab, row, labels)
          const updated = yield* gitlab
            .write(row, { _tag: "AddLabels", labels }, RestMergeRequest)
            .pipe(
              Effect.mapError(
                failedOf("the labels may have been added", {
                  message: GitLabMessages.text("labels.refused"),
                  reason: "GitLab refused the labels.",
                }),
              ),
            )
          return { labels: [...labelNamesOf(updated)] }
        }),
    },
    writesAllowed,
  )

/** `gitlab.remove_labels`. */
export const removeLabels = (gitlab: GitLab["Service"], writesAllowed: Effect.Effect<boolean>) =>
  writeFunction(
    {
      id: "remove_labels",
      label: GitLabMessages.text("function.removeLabels"),
      description:
        "Remove labels from a merge request, named exactly; one it does not have changes nothing. A label holds no comma. Gives its labels once removed. Asks the person first, unless the script was approved with this write.",
      inputs: [labelsInput("function.removeLabels.help")],
      outputs: [labelsOutput],
      preview: (row, input) =>
        Effect.gen(function* () {
          const labels = yield* labelsOf(input)
          const held = row.mergeRequest.labels
          const absent = labels.filter((label) => !held.includes(label))
          return {
            text: null,
            facts: [
              fact("labels.fact.remove", labels.join(", ")),
              ...(absent.length === 0 ? [] : [fact("labels.fact.absent", absent.join(", "))]),
            ],
          }
        }),
      run: (row, input) =>
        Effect.gen(function* () {
          const labels = yield* labelsOf(input)
          const updated = yield* gitlab
            .write(row, { _tag: "RemoveLabels", labels }, RestMergeRequest)
            .pipe(
              Effect.mapError(
                failedOf("the labels may have been removed", {
                  message: GitLabMessages.text("labels.refused"),
                  reason: "GitLab refused the labels.",
                }),
              ),
            )
          return { labels: [...labelNamesOf(updated)] }
        }),
    },
    writesAllowed,
  )

/** The user names of `input` with their ids: every one GitLab knows, or the first it does not. */
const reviewersOf = (gitlab: GitLab["Service"], input: Readonly<Record<string, Value>>) =>
  Effect.gen(function* () {
    const found = usernamesInputOf(input.reviewers ?? null)
    if (found._tag === "Empty") {
      return yield* refused(
        GitLabMessages.text("reviewers.none"),
        "No user name was given. Nothing was sent.",
      )
    }
    if (found._tag === "NotAUsername") {
      return yield* refused(
        GitLabMessages.text("reviewers.invalid", { username: found.username }),
        `"${found.username}" cannot be a user name of GitLab. Nothing was sent.`,
      )
    }
    return yield* Effect.forEach(found.usernames, (username) =>
      gitlab.userId(username).pipe(
        Effect.mapError(checkFailedOf),
        Effect.flatMap((id) =>
          id === null
            ? Effect.fail(
                refused(
                  GitLabMessages.text("reviewers.unknown", { username }),
                  `GitLab knows no user "${username}". Nothing was sent.`,
                ),
              )
            : Effect.succeed({ username, id }),
        ),
      ),
    )
  })

/** `gitlab.add_reviewers`. */
export const addReviewers = (gitlab: GitLab["Service"], writesAllowed: Effect.Effect<boolean>) =>
  writeFunction(
    {
      id: "add_reviewers",
      label: GitLabMessages.text("function.addReviewers"),
      description:
        "Ask people to review a merge request, by their user names, besides its reviewers now (read again just before). A name GitLab does not know refuses the whole call before anything is sent. Some GitLab tiers keep a single reviewer: `reviewers` says whom GitLab kept. Asks the person first, unless the script was approved with this write.",
      inputs: [
        {
          name: "reviewers",
          type: { list: "string" },
          label: GitLabMessages.text("field.reviewers"),
          help: GitLabMessages.text("function.addReviewers.help"),
        },
      ],
      outputs: [
        {
          name: "reviewers",
          type: { list: "string" },
          label: GitLabMessages.text("field.reviewers"),
          description: "The user names of its reviewers, as GitLab kept them.",
          trust: "team",
        },
      ],
      preview: (row, input) =>
        Effect.gen(function* () {
          const wanted = yield* reviewersOf(gitlab, input)
          const held = row.mergeRequest.reviewers
          const already = wanted.filter((one) => held.includes(one.username))
          return {
            text: null,
            facts: [
              fact("reviewers.fact.add", wanted.map((one) => one.username).join(", ")),
              ...(already.length === 0
                ? []
                : [fact("reviewers.fact.already", already.map((one) => one.username).join(", "))]),
            ],
          }
        }),
      run: (row, input) =>
        Effect.gen(function* () {
          const wanted = yield* reviewersOf(gitlab, input)
          const now = yield* gitlab.current(row).pipe(Effect.mapError(checkFailedOf))
          const held = (now.reviewers ?? []).flatMap((user) =>
            user.id === undefined ? [] : [user.id],
          )
          const added = wanted.filter((one) => !held.includes(one.id))
          if (added.length === 0) {
            return { reviewers: (now.reviewers ?? []).map((user) => user.username) }
          }
          const updated = yield* gitlab
            .write(
              row,
              { _tag: "SetReviewers", reviewerIds: [...held, ...added.map((one) => one.id)] },
              RestMergeRequest,
            )
            .pipe(
              Effect.mapError(
                failedOf("the reviewers may have been added", {
                  message: GitLabMessages.text("reviewers.refused"),
                  reason: "GitLab refused the reviewers.",
                }),
              ),
            )
          return { reviewers: (updated.reviewers ?? []).map((user) => user.username) }
        }),
    },
    writesAllowed,
  )

/** The discussion `id` of the merge request, or why it is not one to write in. */
const discussionOf = (gitlab: GitLab["Service"], row: MergeRequestRow, id: string) =>
  Effect.gen(function* () {
    const notHere = refused(
      GitLabMessages.text("discussion.notHere"),
      `${referenceOf(row.mergeRequest)} has no discussion "${id}": give the id of one of its discussions (list_discussions). Nothing was sent.`,
    )
    if (!isDiscussionId(id)) return yield* notHere
    return yield* gitlab.discussion(row, id).pipe(
      Effect.catchIf(
        (error) => error._tag === "RemoteError" && error.reason === "missing",
        () => Effect.fail(notHere),
      ),
      Effect.mapError((error) => (error instanceof OperationFailed ? error : checkFailedOf(error))),
    )
  })

/** The text of a comment as it leaves, or why there is none. */
const commentOf = (input: Readonly<Record<string, Value>>) => {
  const body = textOf(input.body).trim()
  return body === ""
    ? Effect.fail(
        refused(GitLabMessages.text("comment.empty"), "The comment has no text. Nothing was sent."),
      )
    : Effect.succeed(inertOf(body))
}

/** `gitlab.post_comment`. */
export const postComment = (gitlab: GitLab["Service"], writesAllowed: Effect.Effect<boolean>) =>
  writeFunction(
    {
      id: "post_comment",
      label: GitLabMessages.text("function.postComment"),
      description:
        "Comment on a merge request, or reply in one of its discussions (`discussion`, its id from list_discussions; one of another merge request is refused). Mentions and quick actions are escaped: nobody is notified, nothing runs. Gives the link of the note. Asks the person first, unless the script was approved with this write.",
      inputs: [
        { name: "body", type: "markdown", label: GitLabMessages.text("function.body") },
        {
          name: "discussion",
          type: "string",
          label: GitLabMessages.text("function.discussion"),
          help: GitLabMessages.text("function.postComment.discussion.help"),
          required: false,
        },
      ],
      outputs: [
        {
          name: "url",
          type: "url",
          label: GitLabMessages.text("function.noteUrl"),
          description: "The link of the note on GitLab.",
        },
      ],
      preview: (row, input) =>
        Effect.gen(function* () {
          const text = yield* commentOf(input)
          const discussion = textOf(input.discussion)
          if (discussion !== "") yield* discussionOf(gitlab, row, discussion)
          return {
            text,
            facts: discussion === "" ? [] : [fact("comment.fact.reply", discussion)],
          }
        }),
      allow: GitLabMessages.text("comment.allow"),
      run: (row, input) =>
        Effect.gen(function* () {
          const text = yield* commentOf(input)
          const discussion = textOf(input.discussion)
          if (discussion !== "") yield* discussionOf(gitlab, row, discussion)
          const note = yield* gitlab
            .write(
              row,
              discussion === ""
                ? { _tag: "Note", body: text }
                : { _tag: "Reply", discussion, body: text },
              RestCreated,
            )
            .pipe(
              Effect.mapError(
                failedOf("the comment may have been posted", {
                  message: GitLabMessages.text("comment.refused"),
                  reason: "GitLab refused the comment.",
                }),
              ),
            )
          return { url: `${row.mergeRequest.url}#note_${note.id}` }
        }),
    },
    writesAllowed,
  )

/** The thread `id` of the merge request, which can be resolved, or why it cannot. */
const threadOf = (gitlab: GitLab["Service"], row: MergeRequestRow, id: string) =>
  Effect.flatMap(discussionOf(gitlab, row, id), (discussion) =>
    isResolvable(discussion)
      ? Effect.succeed(discussion)
      : Effect.fail(
          refused(
            GitLabMessages.text("discussion.notResolvable"),
            `Discussion "${id}" is a comment, not a thread: it cannot be resolved. Nothing was sent.`,
          ),
        ),
  )

/** Whether every resolvable note of a thread is resolved. */
const isResolvedNow = (discussion: Effect.Success<ReturnType<typeof threadOf>>) =>
  discussion.notes.every((note) => note.resolvable !== true || note.resolved === true)

/** `gitlab.resolve_discussion`. */
export const resolveDiscussion = (
  gitlab: GitLab["Service"],
  writesAllowed: Effect.Effect<boolean>,
) =>
  writeFunction(
    {
      id: "resolve_discussion",
      label: GitLabMessages.text("function.resolveDiscussion"),
      description:
        "Resolve a thread of a merge request (`discussion`, its id from list_discussions), or reopen it with `resolved: false`. A comment that is not a thread, or a discussion of another merge request, is refused. A thread already so is left as it is. Asks the person first, unless the script was approved with this write.",
      inputs: [
        {
          name: "discussion",
          type: "string",
          label: GitLabMessages.text("function.discussion"),
        },
        {
          name: "resolved",
          type: "boolean",
          label: GitLabMessages.text("function.resolved"),
          required: false,
          default: true,
        },
      ],
      outputs: [
        {
          name: "resolved",
          type: "boolean",
          label: GitLabMessages.text("function.resolved"),
          description: "Whether the thread is resolved now.",
        },
      ],
      preview: (row, input) =>
        Effect.gen(function* () {
          const id = textOf(input.discussion)
          yield* threadOf(gitlab, row, id)
          return {
            text: null,
            facts: [
              fact(
                input.resolved === false ? "discussion.fact.reopen" : "discussion.fact.resolve",
                id,
              ),
            ],
          }
        }),
      run: (row, input) =>
        Effect.gen(function* () {
          const id = textOf(input.discussion)
          const resolved = input.resolved !== false
          const thread = yield* threadOf(gitlab, row, id)
          if (isResolvedNow(thread) === resolved) return { resolved }
          yield* gitlab.write(row, { _tag: "Resolve", discussion: id, resolved }, RestWritten).pipe(
            Effect.mapError(
              failedOf("the thread may have changed", {
                message: GitLabMessages.text("discussion.refused"),
                reason: "GitLab refused to change the thread.",
              }),
            ),
          )
          return { resolved }
        }),
    },
    writesAllowed,
  )

/** The description `input` writes over the one read (`row`), or why it may not leave. */
const descriptionOf = (row: MergeRequestRow, input: Readonly<Record<string, Value>>) =>
  Effect.gen(function* () {
    if (row.descriptionCut) {
      return yield* refused(
        GitLabMessages.text("description.tooLong"),
        "The description is longer than Daive holds: it cannot write over it. Nothing was sent.",
      )
    }
    const update = descriptionUpdateOf(row.description, textOf(input.description))
    if (update._tag === "InHtmlBlock") {
      return yield* refused(
        GitLabMessages.text("description.inHtmlBlock"),
        `A line sits inside an HTML block of the description, where Daive cannot keep a mention from notifying: a new line, or one with an @ (or a tag such as <select>) that may not have acted until now. Put a blank line before it, or take that out. Nothing was sent. The line: ${update.line}`,
      )
    }
    return update
  })

const sameText = (a: string, b: string) =>
  a.split(/\r?\n/).join("\n") === b.split(/\r?\n/).join("\n")

/** `gitlab.update_description`. */
export const updateDescription = (
  gitlab: GitLab["Service"],
  writesAllowed: Effect.Effect<boolean>,
) =>
  writeFunction(
    {
      id: "update_description",
      label: GitLabMessages.text("function.updateDescription"),
      description:
        "Replace the description of a merge request. It is written over the description Daive read (get_merge_request gives it): when GitLab's has changed since, nothing is sent and it is refused, so that nobody's edit is lost; call again once Daive has read it again. A line already in it is sent as it is, mentions included; on a new or changed line, quick actions and mentions are escaped, as they are on a line already there that could start to act because the lines around it changed. A new line inside an HTML block is refused. Nothing is sent when nothing changes. Asks the person first, unless the script was approved with this write.",
      inputs: [
        {
          name: "description",
          type: "markdown",
          label: GitLabMessages.text("field.description"),
          multiline: true,
        },
      ],
      outputs: [
        {
          name: "changed",
          type: "boolean",
          label: GitLabMessages.text("description.changedOutput"),
          description: "Whether it was sent: false when it was the same as the one read.",
        },
        {
          name: "description",
          type: "markdown",
          label: GitLabMessages.text("field.description"),
          description: "The description as it was sent, escapes included.",
          trust: "team",
        },
      ],
      preview: (row, input) =>
        Effect.map(descriptionOf(row, input), (update) =>
          update._tag === "Unchanged"
            ? {
                text: null,
                facts: [fact("description.fact.unchanged", referenceOf(row.mergeRequest))],
              }
            : {
                text: update.text,
                facts: [
                  fact("description.fact.added", update.added.join("\n")),
                  fact("description.fact.removed", update.removed.join("\n")),
                ],
              },
        ),
      run: (row, input) =>
        Effect.gen(function* () {
          const update = yield* descriptionOf(row, input)
          if (update._tag === "Unchanged") return { changed: false, description: row.description }
          // Read again just before: an edit made on GitLab since Daive read it is never lost.
          const now = yield* gitlab.current(row).pipe(Effect.mapError(checkFailedOf))
          if (!sameText(now.description ?? "", row.description)) {
            return yield* refused(
              GitLabMessages.text("description.changed"),
              "The description changed on GitLab since Daive read it: nothing was sent. Call again once Daive has read it again (within a minute), or read it with get_merge_request and fresh.",
            )
          }
          yield* gitlab
            .write(row, { _tag: "SetDescription", description: update.text }, RestWritten)
            .pipe(
              Effect.mapError(
                failedOf("the description may have been changed", {
                  message: GitLabMessages.text("description.refused"),
                  reason: "GitLab refused the description.",
                }),
              ),
            )
          return { changed: true, description: update.text }
        }),
    },
    writesAllowed,
  )

/**
 * The manual job `input` names in the head pipeline, read now, or why it cannot be played. The
 * head pipeline must be the one Daive read of the merge request (`row`), which its card and its
 * run share: a push between my yes and the run starts another pipeline, whose job I never saw.
 */
const manualJobOf = (
  gitlab: GitLab["Service"],
  row: MergeRequestRow,
  input: Readonly<Record<string, Value>>,
) =>
  Effect.gen(function* () {
    const wanted = textOf(input.job).trim()
    const pipeline = yield* gitlab.pipelineNow(row).pipe(Effect.mapError(checkFailedOf))
    if (pipeline.pipeline === null) {
      return yield* refused(
        GitLabMessages.text("job.noPipeline"),
        `${referenceOf(row.mergeRequest)} has no pipeline. Nothing was sent.`,
      )
    }
    if (pipeline.pipeline.id !== row.pipelineId) {
      return yield* refused(
        GitLabMessages.text("job.pipelineMoved"),
        `The head pipeline of ${referenceOf(row.mergeRequest)} is #${pipeline.pipeline.id}, not the one Daive read${row.pipelineId === null ? "" : ` (#${row.pipelineId})`}: a push started it since. Nothing was sent. Call again once Daive has read it again (within a minute).`,
      )
    }
    if (!pipeline.readable) {
      return yield* refused(
        GitLabMessages.text("job.unreadable"),
        "The token may not read the jobs of this pipeline. Nothing was sent.",
      )
    }
    const found = jobOf(pipeline.jobs, wanted)
    switch (found._tag) {
      case "Job":
        return { job: found.job, pipeline: pipeline.pipeline }
      case "Unknown":
        return yield* refused(
          GitLabMessages.text("job.unknown", { job: wanted }),
          `The head pipeline has no job "${wanted}" (by its name or its id). Nothing was sent.`,
        )
      case "Several":
        return yield* refused(
          GitLabMessages.text("job.several", { job: wanted }),
          `Several jobs of the head pipeline are named "${wanted}" (ids ${found.jobs.map((one) => `${one.id} in ${one.stage}`).join(", ")}): give the id of one. Nothing was sent.`,
        )
      case "NotManual":
        return yield* refused(
          GitLabMessages.text("job.notManual", { job: found.job.name }),
          `Job "${found.job.name}" is ${found.job.status}, not manual: only a manual job can be played. Nothing was sent.`,
        )
    }
  })

/** `gitlab.play_job`. */
export const playJob = (gitlab: GitLab["Service"], writesAllowed: Effect.Effect<boolean>) =>
  writeFunction(
    {
      id: "play_job",
      label: GitLabMessages.text("function.playJob"),
      description:
        "Start a manual job of the head pipeline of a merge request, by its name or its id (get_pipeline gives both). The pipeline is the one Daive read (get_pipeline's): when a push has started another since, nothing is sent and it is refused; call again once Daive has read it again. Refused too when it has no pipeline, when the job is not manual, or when its name names several jobs. Gives the job's id, its status and its link. Asks the person first, unless the script was approved with this write.",
      inputs: [
        {
          name: "job",
          type: "string",
          label: GitLabMessages.text("function.job"),
          help: GitLabMessages.text("function.job.help"),
        },
      ],
      outputs: [
        {
          name: "id",
          type: "number",
          label: GitLabMessages.text("function.jobId"),
          description: "The id of the job.",
        },
        {
          name: "status",
          type: "string",
          label: GitLabMessages.text("function.jobStatus"),
          description: "Its status once started, as GitLab says it (`pending`…).",
        },
        {
          name: "url",
          type: "url",
          label: GitLabMessages.text("function.jobUrl"),
          description: "Its page on GitLab, or null.",
          required: false,
        },
      ],
      preview: (row, input) =>
        Effect.map(manualJobOf(gitlab, row, input), ({ job, pipeline }) => ({
          text: null,
          facts: [
            fact("job.fact.job", `${job.name} (#${job.id})`),
            fact("job.fact.stage", job.stage),
            fact("job.fact.pipeline", `#${pipeline.id}`),
          ],
        })),
      allow: GitLabMessages.text("job.allow"),
      run: (row, input) =>
        Effect.gen(function* () {
          const { job } = yield* manualJobOf(gitlab, row, input)
          const played = yield* gitlab
            .write(row, { _tag: "PlayJob", job: job.id }, RestPlayedJob)
            .pipe(
              Effect.mapError(
                failedOf("the job may have started", {
                  message: GitLabMessages.text("job.refused", { job: job.name }),
                  reason: "GitLab refused to start the job.",
                }),
              ),
            )
          return { id: played.id, status: played.status, url: job.url }
        }),
    },
    writesAllowed,
  )

/**
 * The commit an approval names: the head Daive read, in full; or why there is none. A `sha` given
 * must be that one (in full, or its start), so that nothing is approved that Daive did not read.
 */
const shaOf = (row: MergeRequestRow, input: Readonly<Record<string, Value>>) => {
  const read = row.facts.sha
  if (read === null) {
    return Effect.fail(
      refused(
        GitLabMessages.text("approve.noSha"),
        "Daive has not read the head commit of this merge request: nothing was approved.",
      ),
    )
  }
  const given = textOf(input.sha).trim().toLowerCase()
  return given === "" || (/^[0-9a-f]{7,64}$/.test(given) && read.toLowerCase().startsWith(given))
    ? Effect.succeed(read)
    : Effect.fail(
        refused(
          GitLabMessages.text("approve.notRead"),
          `"${textOf(input.sha).trim()}" is not the head commit Daive read of this merge request (${read}): nothing was approved. Read it again (get_merge_request gives its sha), and call again.`,
        ),
      )
}

/** `gitlab.approve`. */
export const approve = (gitlab: GitLab["Service"], writesAllowed: Effect.Effect<boolean>) =>
  writeFunction(
    {
      id: "approve",
      label: GitLabMessages.text("function.approve"),
      description:
        "Approve a merge request, at the head commit Daive read (`sha` of get_merge_request): GitLab refuses when its branch has moved since, so that what is approved is what was read. A `sha` given must be that commit (in full, or its first characters): another is refused before anything is sent. Gives the commit approved, in full. Asks the person first, unless the script was approved with this write.",
      inputs: [
        {
          name: "sha",
          type: "string",
          label: GitLabMessages.text("field.sha"),
          help: GitLabMessages.text("function.approve.sha.help"),
          required: false,
        },
      ],
      outputs: [
        {
          name: "sha",
          type: "string",
          label: GitLabMessages.text("field.sha"),
          description: "The commit approved.",
        },
      ],
      preview: (row, input) =>
        Effect.map(shaOf(row, input), (sha) => ({
          text: null,
          facts: [
            fact("approve.fact.commit", sha),
            fact("approve.fact.branch", row.mergeRequest.sourceBranch),
          ],
        })),
      allow: GitLabMessages.text("approve.allow"),
      run: (row, input) =>
        Effect.gen(function* () {
          const sha = yield* shaOf(row, input)
          yield* gitlab.write(row, { _tag: "Approve", sha }, RestWritten).pipe(
            Effect.mapError((error) =>
              // GitLab says 401 to an approval it does not allow: mine, approved already.
              error._tag === "RemoteError" && error.status === 401
                ? refused(
                    GitLabMessages.text("approve.notAllowed"),
                    "GitLab does not let the person approve this merge request (approved already, their own, or not an approver). Nothing was approved.",
                  )
                : new OperationFailed(
                    writeFailedOf(error, "it may have been approved", {
                      message: GitLabMessages.text("approve.moved"),
                      reason:
                        "GitLab refused the approval: the branch has moved past the commit Daive read. Nothing was approved: read it again and call again.",
                    }),
                  ),
            ),
          )
          return { sha }
        }),
    },
    writesAllowed,
  )

/** The functions of the code I write, but the review's. */
export const functionsOf = (gitlab: GitLab["Service"], writesAllowed: Effect.Effect<boolean>) => [
  getMergeRequest(gitlab),
  listDiscussions(gitlab),
  getPipeline(gitlab),
  addLabels(gitlab, writesAllowed),
  removeLabels(gitlab, writesAllowed),
  addReviewers(gitlab, writesAllowed),
  postComment(gitlab, writesAllowed),
  resolveDiscussion(gitlab, writesAllowed),
  updateDescription(gitlab, writesAllowed),
  playJob(gitlab, writesAllowed),
  approve(gitlab, writesAllowed),
]
