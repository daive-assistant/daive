import type { FieldType, Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec } from "@daive/sdk/server"
import { Clock, Duration, Effect, Option } from "effect"
import { GitLabMessages } from "../../messages.ts"
import { referenceOf } from "../../shared/reference.ts"
import { RestCreated, RestPostedDiscussion } from "../domain/rest.ts"
import {
  positionOf,
  type ReviewComment,
  reviewPlanOf,
  reviewPreviewTextOf,
} from "../domain/review.ts"
import type { MergeRequestRow } from "../domain/rows.ts"
import type { GitLab } from "./gitlab.ts"
import { writeFailedOf, writeFunction } from "./writes.ts"

/** `gitlab.post_review`, by its name in the plugin. */
export const POST_REVIEW = "post_review"

/** `gitlab.draft_review`, by its name in the plugin. */
export const DRAFT_REVIEW = "draft_review"

/**
 * How long a review starts new posts, from the start of its run, the read of the diff included:
 * past it, what is left is for another call. One post may take up to 20 s, and an operation 30 s
 * in all, so that the last post started ends before the operation's time limit, and a post that
 * GitLab took is never lost from `partial`. The diff is read within it too, or nothing is posted.
 */
export const POSTING_BUDGET_MS = 8_000

/** The comments `input` asks to post, or why none may leave. */
const planOf = (input: Readonly<Record<string, Value>>) => {
  const plan = reviewPlanOf(input.comments ?? null)
  return plan._tag === "Invalid"
    ? Effect.fail(
        new OperationFailed({
          message: GitLabMessages.text("review.invalid"),
          reason: plan.reason,
        }),
      )
    : Effect.succeed(plan)
}

const placeOf = (comment: ReviewComment) =>
  comment.position === null ? "" : ` (${comment.position.file}:${comment.position.line})`

/** What a review sends per comment, and what it keeps of each sent. */
interface Mode {
  /** The output of what was sent, and the key of its item besides `id`. */
  readonly output: string
  readonly key: string
  /** Sends one comment, on its line when it has one: what the output keeps of it. */
  readonly send: (
    gitlab: GitLab["Service"],
    row: MergeRequestRow,
    comment: ReviewComment,
    refs: Parameters<typeof positionOf>[1],
  ) => Effect.Effect<string | number, OperationFailed, never>
  /** Some of them were sent, then it stopped. */
  readonly partly: (sent: number, total: number) => ReturnType<typeof GitLabMessages.text>
  /** In English: what was sent. */
  readonly noun: string
}

const refusedPlace = {
  message: GitLabMessages.text("review.refusedPlace"),
  reason:
    "GitLab refused the comment (400): its line is likely not in the diff. Give a line the diff shows, or comment without a line.",
}

/**
 * The comments of a review, one at a time within `POSTING_BUDGET_MS`: what was sent before a
 * failure, or before the budget ran out, is given as `partial`, so that a second call sends only
 * the others.
 */
const runReview = (
  gitlab: GitLab["Service"],
  mode: Mode,
  row: MergeRequestRow,
  input: Readonly<Record<string, Value>>,
) =>
  Effect.gen(function* () {
    // The operation's time limit runs from here: every step below counts against the budget.
    const started = yield* Clock.currentTimeMillis
    const { comments } = yield* planOf(input)
    if (comments.length === 0) return { [mode.output]: [] }
    const mr = row.mergeRequest
    const onLines = comments.some((comment) => comment.position !== null)
    const read = onLines
      ? yield* gitlab.diffRefs(row).pipe(
          Effect.mapError(
            (failed) =>
              new OperationFailed({
                message: failed.message,
                reason: `The diff of ${referenceOf(mr)} could not be read (${failed.reason}). Nothing was sent.`,
              }),
          ),
          // A read tried again may take a minute: within the budget, or nothing is sent.
          Effect.timeoutOption(Duration.millis(POSTING_BUDGET_MS)),
        )
      : Option.some(null)
    if (Option.isNone(read)) {
      return yield* new OperationFailed({
        message: mode.partly(0, comments.length),
        reason: `GitLab took too long to give the diff of ${referenceOf(mr)}. Nothing was posted: call again.`,
      })
    }
    const refs = read.value
    if (onLines && refs === null) {
      return yield* new OperationFailed({
        message: GitLabMessages.text("review.noDiff"),
        reason: `GitLab has not computed the diff of ${referenceOf(mr)} yet: no line to comment on. Nothing was sent. Try again later, or comment without a line.`,
      })
    }
    const sent: Array<Record<string, string | number>> = []
    const partial = () => ({ [mode.output]: sent.map((one) => ({ ...one })) })
    for (const comment of comments) {
      if ((yield* Clock.currentTimeMillis) - started > POSTING_BUDGET_MS) {
        return yield* new OperationFailed({
          message: mode.partly(sent.length, comments.length),
          reason: `Posted ${sent.length} of ${comments.length} ${mode.noun} in the time a call has. Call again with the others only.`,
          partial: partial(),
        })
      }
      const kept = yield* mode.send(gitlab, row, comment, refs).pipe(
        Effect.mapError(
          (failed) =>
            new OperationFailed({
              message:
                sent.length === 0 ? failed.message : mode.partly(sent.length, comments.length),
              reason: `Comment ${comment.id}${placeOf(comment)} was not sent: ${failed.reason} ${sent.length} of ${comments.length} ${mode.noun} were sent before it.`,
              partial: partial(),
            }),
        ),
      )
      sent.push({ id: comment.id, [mode.key]: kept })
    }
    return partial()
  })

/** One comment posted as a thread: the link of its note. */
const posting: Mode = {
  output: "posted",
  key: "url",
  noun: "comments",
  partly: (posted, total) => GitLabMessages.text("review.partly", { posted, total }),
  send: (gitlab, row, comment, refs) =>
    gitlab
      .write(
        row,
        { _tag: "Thread", body: comment.text, position: positionOf(comment, refs) },
        RestPostedDiscussion,
      )
      .pipe(
        Effect.map((posted) => {
          const url = row.mergeRequest.url
          const note = posted.notes[0]?.id
          return note === undefined ? url : `${url}#note_${note}`
        }),
        Effect.mapError((error) => {
          const failed = writeFailedOf(error, "the comment may have been posted", refusedPlace)
          return new OperationFailed(failed)
        }),
      ),
}

/** One comment kept as a draft note: its id. */
const drafting: Mode = {
  output: "drafted",
  key: "draft",
  noun: "draft comments",
  partly: (drafted, total) => GitLabMessages.text("review.draftedPartly", { drafted, total }),
  send: (gitlab, row, comment, refs) =>
    gitlab
      .write(
        row,
        { _tag: "DraftNote", body: comment.text, position: positionOf(comment, refs) },
        RestCreated,
      )
      .pipe(
        Effect.map((draft) => draft.id),
        Effect.mapError(
          (error) =>
            new OperationFailed(
              writeFailedOf(error, "the draft comment may have been kept", refusedPlace),
            ),
        ),
      ),
}

/** The confirmation of a review: each comment exactly as it leaves. */
const previewOf = (input: Readonly<Record<string, Value>>) =>
  Effect.map(planOf(input), (plan) => ({
    text: reviewPreviewTextOf(plan.comments),
    facts: [
      {
        label: GitLabMessages.text("review.fact.count"),
        value: String(plan.comments.length),
      },
      ...(plan.alreadyPosted === 0
        ? []
        : [
            {
              label: GitLabMessages.text("review.fact.alreadyPosted"),
              value: String(plan.alreadyPosted),
            },
          ]),
    ],
  }))

/** The comments of a review: one record each, and `more` fields. */
const commentType = (more: Readonly<Record<string, "string">>): FieldType => ({
  list: {
    record: { id: "string", body: "markdown", file: "path", line: "number", ...more },
    required: ["id", "body"],
  },
})

/**
 * `gitlab.post_review`: a write on a merge request that posts a review, one GitLab thread per
 * comment, after one confirmation that shows each comment exactly as it leaves (the same plan
 * builds the card and the bodies sent). It skips the items that have a `url` (posted already), so
 * that a review resumed after a failure posts only what is left; a post that fails part way gives
 * what did leave as `partial`.
 */
export const postReview = (
  gitlab: GitLab["Service"],
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<MergeRequestRow> =>
  writeFunction(
    {
      id: POST_REVIEW,
      label: GitLabMessages.text("operation.postReview"),
      description:
        "Post a review on a merge request, after the person confirms it: one GitLab thread per comment. A comment with `file` and `line` goes on that line of the diff (a line of the file as the merge request leaves it); with `file` alone, on the merge request, the file named first; with neither, on the merge request. Items that have a `url` were posted already and are skipped: give back the `url` of each posted item to resume a review that failed part way. Mentions and quick actions are escaped: nobody is notified, nothing runs. Refused while the person has not allowed writes to GitLab.",
      inputs: [
        {
          name: "comments",
          type: commentType({ url: "string" }),
          label: GitLabMessages.text("operation.postReview.comments"),
        },
      ],
      outputs: [
        {
          name: "posted",
          type: { list: { record: { id: "string", url: "url" }, required: ["id", "url"] } },
          label: GitLabMessages.text("operation.postReview.posted"),
          description:
            "Each comment posted now: the id of its item and the link of its note on GitLab.",
        },
      ],
      preview: (_row, input) => previewOf(input),
      allow: GitLabMessages.text("review.allow"),
      run: (row, input) => runReview(gitlab, posting, row, input),
    },
    writesAllowed,
  )

/**
 * `gitlab.draft_review`: the same comments as `post_review`, each kept as a draft note of my
 * review on GitLab, which I publish myself there: Daive never publishes them. A draft that fails
 * part way gives the drafts kept as `partial`.
 */
export const draftReview = (
  gitlab: GitLab["Service"],
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<MergeRequestRow> =>
  writeFunction(
    {
      id: DRAFT_REVIEW,
      label: GitLabMessages.text("operation.draftReview"),
      description:
        "Keep a review on a merge request as draft comments, one GitLab draft note per comment, that the person reads and publishes themselves on GitLab: nobody sees them before, and Daive never publishes them. A comment with `file` and `line` goes on that line of the diff (a line of the file as the merge request leaves it); with `file` alone, on the merge request, the file named first; with neither, on the merge request. Mentions and quick actions are escaped: nobody is notified, nothing runs. When it fails part way, `drafted` says which were kept: call again with the others only.",
      inputs: [
        {
          name: "comments",
          type: commentType({}),
          label: GitLabMessages.text("operation.draftReview.comments"),
        },
      ],
      outputs: [
        {
          name: "drafted",
          type: { list: { record: { id: "string", draft: "number" }, required: ["id", "draft"] } },
          label: GitLabMessages.text("operation.draftReview.drafted"),
          description:
            "Each comment kept as a draft now: the id of its item and of its draft note.",
        },
      ],
      preview: (_row, input) => previewOf(input),
      allow: GitLabMessages.text("review.draftAllow"),
      run: (row, input) => runReview(gitlab, drafting, row, input),
    },
    writesAllowed,
  )
