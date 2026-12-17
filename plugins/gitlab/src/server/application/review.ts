import type { OperationPreview, RemoteFailed, Text, Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec, type RemoteError } from "@daive/sdk/server"
import { Clock, Duration, Effect, Option } from "effect"
import { GitLabMessages } from "../../messages.ts"
import { MERGE_REQUEST_KIND, PLUGIN_ID } from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import {
  discussionBodyOf,
  type ReviewComment,
  reviewPlanOf,
  reviewPreviewTextOf,
} from "../domain/review.ts"
import type { MergeRequestRow } from "../domain/rows.ts"
import type { GitLab } from "./gitlab.ts"

/** `gitlab.post_review`, by its name in the plugin. */
export const POST_REVIEW = "post_review"

/**
 * How long a review starts new posts, from the start of its run, the read of the diff included:
 * past it, what is left is for another call. One post may take up to 20 s, and an operation 30 s
 * in all, so that the last post started ends before the operation's time limit, and a post that
 * GitLab took is never lost from `partial`. The diff is read within it too, or nothing is posted.
 */
export const POSTING_BUDGET_MS = 8_000

/** Why a review is refused before anything is shown or sent: writes are off in the settings. */
const writesOff = () =>
  new OperationFailed({
    message: GitLabMessages.text("review.writesOff"),
    reason:
      "Daive may not write on GitLab: the person turned writes off in the GitLab settings. Nothing was posted. Give them the review in your answer instead.",
  })

/** A post GitLab did not take, in my words and in the model's. Never the token, never a header. */
const postFailedOf = (error: RemoteError | RemoteFailed): { message: Text; reason: string } => {
  if (error._tag === "RemoteFailed") {
    return { message: error.message, reason: "GitLab is not configured in Daive." }
  }
  switch (error.reason) {
    case "unreachable":
    case "limited":
      return {
        message: GitLabMessages.text("review.unanswered"),
        reason:
          "GitLab did not answer: the comment may have been posted. Check the merge request before calling again.",
      }
    case "refused":
      return {
        message: GitLabMessages.text("review.refused"),
        reason: "GitLab refuses the token.",
      }
    case "forbidden":
      return {
        message: GitLabMessages.text("review.forbidden"),
        reason: "The token may not write on GitLab: it needs the `api` scope.",
      }
    case "missing":
      return {
        message: GitLabMessages.text("read.missing"),
        reason: "GitLab does not know this merge request, or the token cannot see it.",
      }
    default:
      return error.status === 400
        ? {
            message: GitLabMessages.text("review.refusedPlace"),
            reason:
              "GitLab refused the comment (400): its line is likely not in the diff. Give a line the diff shows, or comment without a line.",
          }
        : {
            message: GitLabMessages.text("review.failed"),
            reason: `GitLab answered with an error${error.status === null ? "" : ` ${error.status}`}.`,
          }
  }
}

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

/**
 * `gitlab.post_review`: a write on a merge request that posts a review, one GitLab thread per
 * comment, after one confirmation that shows each comment exactly as it leaves (the same plan
 * builds the card and the bodies sent). Refused before any preview while writes are off
 * (`allowWrites`). Each post is sent once and never again, marked as Daive's own doing. It skips
 * the items that have a `url` (posted already), so that a review resumed after a failure posts
 * only what is left; a post that fails part way gives what did leave as `partial`.
 */
export const postReview = (
  gitlab: GitLab["Service"],
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<MergeRequestRow> => {
  const allowed = Effect.flatMap(writesAllowed, (on) =>
    on ? Effect.void : Effect.fail(writesOff()),
  )
  return {
    id: POST_REVIEW,
    kind: "merge_request",
    label: GitLabMessages.text("operation.postReview"),
    description:
      "Post a review on a merge request, after the person confirms it: one GitLab thread per comment. A comment with `file` and `line` goes on that line of the diff (a line of the file as the merge request leaves it); with `file` alone, on the merge request, the file named first; with neither, on the merge request. Items that have a `url` were posted already and are skipped: give back the `url` of each posted item to resume a review that failed part way. Mentions and quick actions are escaped: nobody is notified, nothing runs. Refused while the person has not allowed writes to GitLab.",
    inputs: [
      {
        name: "comments",
        type: {
          list: {
            record: {
              id: "string",
              body: "markdown",
              file: "path",
              line: "number",
              url: "string",
            },
            required: ["id", "body"],
          },
        },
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
    effect: "write",
    trust: "own",
    confirm: {
      preview: (row, input) =>
        Effect.gen(function* () {
          yield* allowed
          const plan = yield* planOf(input)
          const mr = row.mergeRequest
          return {
            operation: `${PLUGIN_ID}.${POST_REVIEW}`,
            label: GitLabMessages.text("operation.postReview"),
            target: { kind: MERGE_REQUEST_KIND, id: mr.id, label: referenceOf(mr) },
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
          } satisfies OperationPreview
        }),
      allow: GitLabMessages.text("review.allow"),
    },
    run: (row, input) =>
      Effect.gen(function* () {
        // The operation's time limit runs from here: every step below counts against the budget.
        const started = yield* Clock.currentTimeMillis
        // Checked again: the setting may have been turned off while the card waited.
        yield* allowed
        const { comments } = yield* planOf(input)
        if (comments.length === 0) return { posted: [] }
        const mr = row.mergeRequest
        const onLines = comments.some((comment) => comment.position !== null)
        const read = onLines
          ? yield* gitlab.diffRefs(row).pipe(
              Effect.mapError(
                (failed) =>
                  new OperationFailed({
                    message: failed.message,
                    reason: `The diff of ${referenceOf(mr)} could not be read (${failed.reason}). Nothing was posted.`,
                  }),
              ),
              // A read tried again may take a minute: within the budget, or nothing is posted.
              Effect.timeoutOption(Duration.millis(POSTING_BUDGET_MS)),
            )
          : Option.some(null)
        if (Option.isNone(read)) {
          return yield* new OperationFailed({
            message: GitLabMessages.text("review.partly", { posted: 0, total: comments.length }),
            reason: `GitLab took too long to give the diff of ${referenceOf(mr)}. Nothing was posted: call again.`,
          })
        }
        const refs = read.value
        if (onLines && refs === null) {
          return yield* new OperationFailed({
            message: GitLabMessages.text("review.noDiff"),
            reason: `GitLab has not computed the diff of ${referenceOf(mr)} yet: no line to comment on. Nothing was posted. Try again later, or comment without a line.`,
          })
        }
        const posted: Array<{ readonly id: string; readonly url: string }> = []
        const partial = () => ({ posted: posted.map((one) => ({ ...one })) })
        for (const comment of comments) {
          if ((yield* Clock.currentTimeMillis) - started > POSTING_BUDGET_MS) {
            return yield* new OperationFailed({
              message: GitLabMessages.text("review.partly", {
                posted: posted.length,
                total: comments.length,
              }),
              reason: `Posted ${posted.length} of ${comments.length} comments in the time an operation has. Call again with the url of each posted item: the others will be posted.`,
              partial: partial(),
            })
          }
          const sent = yield* gitlab.postDiscussion(row, discussionBodyOf(comment, refs)).pipe(
            Effect.mapError((error) => {
              const failed = postFailedOf(error)
              return new OperationFailed({
                message:
                  posted.length === 0
                    ? failed.message
                    : GitLabMessages.text("review.partly", {
                        posted: posted.length,
                        total: comments.length,
                      }),
                reason: `Comment ${comment.id}${placeOf(comment)} was not posted: ${failed.reason} ${posted.length} of ${comments.length} comments were posted before it.`,
                partial: partial(),
              })
            }),
          )
          posted.push({ id: comment.id, url: sent.url })
        }
        return { posted: partial().posted }
      }),
  }
}
