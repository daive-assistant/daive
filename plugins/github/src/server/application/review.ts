import type { Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec } from "@daive/sdk/server"
import { Duration, Effect, Option } from "effect"
import { GitHubMessages } from "../../messages.ts"
import { referenceOf } from "../../shared/reference.ts"
import { RestWritten } from "../domain/answers.ts"
import { isInDiff } from "../domain/diff.ts"
import { type ReviewPlan, reviewPlanOf, reviewPreviewTextOf } from "../domain/review.ts"
import type { PullRequestRow } from "../domain/rows.ts"
import type { ReviewEvent } from "../domain/writes.ts"
import type { GitHub } from "./github.ts"
import { checkFailedOf, refused, writeFailedOf, writeFunction } from "./writes.ts"

/** `github.post_review`, by its name in the plugin. */
export const POST_REVIEW = "post_review"

/** `github.draft_review`, by its name in the plugin. */
export const DRAFT_REVIEW = "draft_review"

/**
 * How long the reads made before a review may take: one write may take 20 s and an operation 30 s
 * in all, so that a review GitHub took is never lost to the time limit.
 */
const READS_BUDGET = Duration.seconds(8)

type Input = Readonly<Record<string, Value>>

const VERDICTS = ["comment", "request_changes"] as const

/** What the review says besides its comments; a draft says nothing until I submit it. */
const eventOf = (input: Input): ReviewEvent =>
  input.verdict === "request_changes" ? "REQUEST_CHANGES" : "COMMENT"

/** The review `input` asks to post, or why it may not leave. */
const planOf = (input: Input) => {
  const plan = reviewPlanOf(input.summary, input.comments)
  return plan._tag === "Invalid"
    ? Effect.fail(
        refused(GitHubMessages.text("review.invalid"), `${plan.reason} Nothing was sent.`),
      )
    : Effect.succeed(plan)
}

/**
 * What must hold before a review leaves, read from GitHub now: no draft of mine waits there (GitHub
 * keeps one, and would refuse), nobody asks changes of themselves, and each line is one the diff
 * shows: GitHub refuses the whole review for one that is not. When the branch moved past the commit
 * the review is on, or the hunks of a file are not given, GitHub alone can tell. Gives the pull
 * request as it is now.
 */
export const reviewable = (
  github: GitHub["Service"],
  row: PullRequestRow,
  event: ReviewEvent,
  comments: ReviewPlan["comments"],
) =>
  Effect.gen(function* () {
    const now = yield* github.current(row).pipe(Effect.mapError(checkFailedOf))
    const reference = referenceOf(row.pullRequest)
    const { draftReview } = now.facts
    if (draftReview !== null) {
      return yield* refused(
        GitHubMessages.text("review.hasDraft"),
        `The person already has a draft review on ${reference}: ${draftReview}. GitHub keeps one at a time: they submit or discard it there first. Nothing was sent.`,
      )
    }
    if ((event === "REQUEST_CHANGES" || event === "APPROVE") && now.pullRequest.author === now.me) {
      return yield* refused(
        GitHubMessages.text("review.ownPullRequest"),
        `${reference} is the person's own pull request: GitHub lets them comment on it only. Nothing was sent.`,
      )
    }
    if (comments.length === 0 || now.pullRequest.headSha !== row.pullRequest.headSha) return now
    const files = yield* github.files(row).pipe(Effect.mapError(checkFailedOf))
    const outside = comments.filter(({ path, line }) => isInDiff(files, path, line) === false)
    if (outside.length > 0) {
      const places = outside.map(({ path, line }) => `${path}:${line}`).join(", ")
      return yield* refused(
        GitHubMessages.text("review.outsideDiff", { count: outside.length }),
        `Not in the diff of ${reference}: ${places}. Give lines the diff shows, or leave \`line\` out to comment on the file as a whole. Nothing was sent.`,
      )
    }
    return now
  }).pipe(
    Effect.timeoutOption(READS_BUDGET),
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Effect.fail(
            refused(
              GitHubMessages.text("write.unread"),
              "GitHub took too long to answer before the review was sent. Nothing was sent: call again.",
            ),
          ),
        onSome: Effect.succeed,
      }),
    ),
  )

const shortShaOf = (row: PullRequestRow) => row.pullRequest.headSha.slice(0, 7)

/** The confirmation of a review: all it says, exactly as it leaves, and the commit it is on. */
const previewOf = (
  github: GitHub["Service"],
  row: PullRequestRow,
  input: Input,
  event: ReviewEvent,
) =>
  Effect.gen(function* () {
    const plan = yield* planOf(input)
    yield* reviewable(github, row, event, plan.comments)
    return {
      text: reviewPreviewTextOf(plan),
      facts: [
        ...(event === null
          ? []
          : [
              {
                label: GitHubMessages.text("review.fact.verdict"),
                value: event === "REQUEST_CHANGES" ? "Request changes" : "Comment",
              },
            ]),
        {
          label: GitHubMessages.text("review.fact.count"),
          value: String(plan.comments.length),
        },
        { label: GitHubMessages.text("review.fact.commit"), value: shortShaOf(row) },
      ],
    }
  })

/** Sends the review, all at once: it is taken whole, or not at all. */
const runReview = (
  github: GitHub["Service"],
  row: PullRequestRow,
  input: Input,
  event: ReviewEvent,
) =>
  Effect.gen(function* () {
    const { body, comments } = yield* planOf(input)
    yield* reviewable(github, row, event, comments)
    const sha = row.pullRequest.headSha
    const review = yield* github
      .write(row, { _tag: "Review", event, sha, body, comments }, RestWritten)
      .pipe(
        Effect.mapError(
          (error) =>
            new OperationFailed(
              writeFailedOf(
                error,
                event === null ? "the draft may have been kept" : "the review may have been posted",
                {
                  message: GitHubMessages.text("review.refused"),
                  reason:
                    "GitHub refused the review, and nothing of it was kept: a line is likely not in the diff, or a draft review waits on GitHub.",
                },
              ),
            ),
        ),
      )
    return { url: review.html_url, comments: comments.length }
  })

const summaryInput = {
  name: "summary",
  type: "markdown",
  label: GitHubMessages.text("review.summary"),
  help: GitHubMessages.text("review.summary.help"),
  required: false,
} as const

const commentsInput = {
  name: "comments",
  type: {
    list: {
      record: { id: "string", body: "markdown", file: "path", line: "number" },
      required: ["body"],
    },
  },
  label: GitHubMessages.text("review.comments"),
  required: false,
} as const

const outputs = [
  {
    name: "url",
    type: "url",
    label: GitHubMessages.text("review.url"),
    description: "The page of the review on GitHub.",
  },
  {
    name: "comments",
    type: "number",
    label: GitHubMessages.text("review.fact.count"),
    description: "How many comments went on a line of the diff.",
  },
] as const

const PLACES =
  "`summary` is its text; a comment with `file` and `line` goes on that line of the diff (a line of the file as the pull request leaves it, that the diff shows); with `file` alone, or with neither, in the text of the review. Give at least one of the two. Mentions, closing words (`Fixes #12`) and commands are made inert: nobody is notified by name, no issue closes, nothing runs."

/**
 * `github.post_review`: one review on a pull request, all its comments at once, after one
 * confirmation that shows it exactly as it leaves (the same plan builds the card and the request).
 */
export const postReview = (
  github: GitHub["Service"],
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<PullRequestRow> =>
  writeFunction(
    {
      id: POST_REVIEW,
      kind: "pull_request",
      label: GitHubMessages.text("operation.postReview"),
      description: `Post a review on a pull request, after the person confirms it: one GitHub review, its comments all at once, so that its author gets one notification. ${PLACES} \`verdict\` is \`comment\` (the default) or \`request_changes\`, which GitHub refuses on the person's own pull request. It never approves. It is posted whole or not at all. Refused while the person has a draft review there, or has not allowed writes to GitHub.`,
      inputs: [
        summaryInput,
        commentsInput,
        {
          name: "verdict",
          type: { choice: [...VERDICTS] },
          label: GitHubMessages.text("review.fact.verdict"),
          required: false,
          default: "comment",
        },
      ],
      outputs,
      preview: (row, input) => previewOf(github, row, input, eventOf(input)),
      allow: GitHubMessages.text("review.allow"),
      run: (row, input) => runReview(github, row, input, eventOf(input)),
    },
    writesAllowed,
  )

/**
 * `github.draft_review`: the same, kept as my draft review on GitHub, which I read and submit
 * myself there: Daive never submits it.
 */
export const draftReview = (
  github: GitHub["Service"],
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<PullRequestRow> =>
  writeFunction(
    {
      id: DRAFT_REVIEW,
      kind: "pull_request",
      label: GitHubMessages.text("operation.draftReview"),
      description: `Keep a review on a pull request as the person's draft on GitHub, that they read and submit themselves there: nobody sees it before, and Daive never submits it. ${PLACES} GitHub keeps one draft review at a time: refused when there is one.`,
      inputs: [summaryInput, commentsInput],
      outputs,
      preview: (row, input) => previewOf(github, row, input, null),
      allow: GitHubMessages.text("review.draftAllow"),
      run: (row, input) => runReview(github, row, input, null),
    },
    writesAllowed,
  )
