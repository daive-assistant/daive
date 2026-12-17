import { isTextKey, type Value } from "@daive/sdk/contracts"
import type { OperationFailed } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Duration, Effect, Fiber, Option } from "effect"
import { TestClock } from "effect/testing"
import type { GitLab } from "../src/server/application/gitlab.ts"
import { POSTING_BUDGET_MS, postReview } from "../src/server/application/review.ts"
import type { MergeRequestRow } from "../src/server/domain/rows.ts"
import { mergeRequest } from "./fixtures.ts"

/**
 * `gitlab.post_review` against the operation's time limit (30 s, which the core puts around its
 * run): whatever the diff's read and each post take, the review ends before it, with what it
 * posted, so that nothing GitLab took is lost to an interruption. On the test clock.
 */

/** The core's time limit around an operation's run. */
const OPERATION_LIMIT = Duration.seconds(30)

const ROW = {
  mergeRequest: { ...mergeRequest(), url: "https://gitlab.example.com/x" },
  project: 1,
  iid: 42,
} as unknown as MergeRequestRow

/** Comments on lines: the diff is read first. */
const comments = (count: number): Value =>
  Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    body: `Comment ${index + 1}.`,
    file: "src/a.ts",
    line: index + 1,
  }))

/** A GitLab whose diff takes `diff` and each post `post`; the bodies posted, in order. */
const slowGitLab = (diff: Duration.Input, post: Duration.Input) => {
  const posted: Array<unknown> = []
  const gitlab = {
    diffRefs: () => Effect.as(Effect.sleep(diff), { baseSha: "a", startSha: "b", headSha: "c" }),
    write: (_row: MergeRequestRow, what: unknown) =>
      Effect.sleep(post).pipe(
        Effect.andThen(
          Effect.sync(() => {
            posted.push(what)
            return { id: `d${posted.length}`, notes: [{ id: posted.length }] }
          }),
        ),
      ),
  } as unknown as GitLab["Service"]
  return { gitlab, posted }
}

/** The review's run under the operation's time limit, as the core runs it: `None` when cut. */
const runUnderLimit = (gitlab: GitLab["Service"], count: number) =>
  Effect.gen(function* () {
    const review = postReview(gitlab, Effect.succeed(true))
    const fiber = yield* Effect.forkChild(
      review
        .run(ROW, { comments: comments(count) })
        .pipe(Effect.flip, Effect.timeoutOption(OPERATION_LIMIT)),
    )
    yield* TestClock.adjust(Duration.minutes(5))
    return yield* Fiber.join(fiber)
  })

describe("gitlab.post_review against the operation's time limit", () => {
  it.effect("ends with what it posted when a slow diff and slow posts would pass the limit", () =>
    Effect.gen(function* () {
      // The diff takes most of the budget, each post as long as a request may take.
      const { gitlab, posted } = slowGitLab(
        Duration.millis(POSTING_BUDGET_MS - 1_000),
        Duration.seconds(20),
      )
      const ended = yield* runUnderLimit(gitlab, 3)
      assert.isTrue(Option.isSome(ended), "cut by the time limit: what was posted is lost")
      const failed: OperationFailed = Option.getOrThrow(ended)
      assert.strictEqual(posted.length, 1)
      assert.deepStrictEqual(failed.partial?.posted, [
        { id: "1", url: "https://gitlab.example.com/x#note_1" },
      ])
      assert.match(failed.reason, /Posted 1 of 3 comments/)
    }),
  )

  it.effect("posts nothing when the diff alone takes the budget, and says so in time", () =>
    Effect.gen(function* () {
      // A read tried again after failures: a minute.
      const { gitlab, posted } = slowGitLab(Duration.seconds(60), Duration.seconds(1))
      const ended = yield* runUnderLimit(gitlab, 2)
      assert.isTrue(Option.isSome(ended), "cut by the time limit")
      const failed: OperationFailed = Option.getOrThrow(ended)
      assert.deepStrictEqual(posted, [])
      assert.match(failed.reason, /Nothing was posted/)
      assert.isTrue(isTextKey(failed.message) && failed.message.key === "gitlab.review.partly")
    }),
  )

  it.effect("posts every comment when GitLab is quick", () =>
    Effect.gen(function* () {
      const { gitlab, posted } = slowGitLab(Duration.millis(100), Duration.millis(200))
      const review = postReview(gitlab, Effect.succeed(true))
      const fiber = yield* Effect.forkChild(review.run(ROW, { comments: comments(3) }))
      yield* TestClock.adjust(Duration.seconds(5))
      const outputs = yield* Fiber.join(fiber)
      assert.strictEqual(posted.length, 3)
      assert.strictEqual((outputs.posted as ReadonlyArray<unknown>).length, 3)
    }),
  )
})
