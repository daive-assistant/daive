import { coreClient } from "@daive/sandbox/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { WorkflowDocument } from "../src/shared/document.ts"
import {
  allow,
  answer,
  card,
  commentsPosted,
  ended,
  headOnDisk,
  homeOf,
  launch,
  onReady,
  place,
  putOnDisk,
  question,
  runWhen,
  withHome,
} from "./fixtures/sandbox.ts"

/** Two comments on the merge request: two writes toward GitLab. */
const TWO_COMMENTS: WorkflowDocument = {
  version: 1,
  label: "Two comments",
  bindings: [{ kind: "gitlab.merge_request" }],
  steps: [
    { id: "first", kind: "function", function: "gitlab.post_comment", inputs: { body: "First." } },
    {
      id: "second",
      kind: "function",
      function: "gitlab.post_comment",
      inputs: { body: "Second." },
    },
  ],
}

/** One comment, on which a cut is played. */
const ONE_COMMENT: WorkflowDocument = {
  version: 1,
  label: "One comment",
  bindings: [{ kind: "gitlab.merge_request" }],
  steps: [
    { id: "post", kind: "function", function: "gitlab.post_comment", inputs: { body: "Once." } },
  ],
}

const TIMEOUT = 60_000

describe("a workflow's writes", () => {
  it.live(
    "asks before each write, every time",
    () =>
      withHome((home) =>
        onReady(
          Effect.gen(function* () {
            place(yield* homeOf, "two-comments", TWO_COMMENTS)
            const run = yield* launch("two-comments")
            const first = yield* card(run)
            assert.lengthOf(yield* commentsPosted, 0, "nothing leaves before my yes")
            yield* allow(run, first)
            const second = yield* card(run, first)
            assert.lengthOf(yield* commentsPosted, 1)
            yield* allow(run, second)
            assert.strictEqual((yield* ended(run)).status, "succeeded")
            assert.lengthOf(yield* commentsPosted, 2)
          }),
          home,
        ),
      ),
    TIMEOUT,
  )

  it.live(
    "cut while sending, never sends again on its own: it asks whether it left",
    () =>
      withHome((home) =>
        Effect.gen(function* () {
          // The card is up when the server closes: the write has not left.
          const run = yield* onReady(
            Effect.gen(function* () {
              place(yield* homeOf, "one-comment", ONE_COMMENT)
              const run = yield* launch("one-comment")
              yield* card(run)
              return run
            }),
            home,
          )
          // As a cut right after the write left would have left it: its head `sending`.
          const head = headOnDisk(home, run, "post")
          assert.isDefined(head)
          if (head !== undefined) putOnDisk(home, run, { ...head, state: "sending" })

          yield* onReady(
            Effect.gen(function* () {
              // The restart stopped it where it was: nothing leaves until I resume it.
              const core = yield* coreClient
              yield* runWhen(run, (it) => it.status === "interrupted")
              assert.lengthOf(yield* commentsPosted, 0)
              yield* core.ResumeRun({ id: run })
              const asked = yield* question(run, "post:sent")
              assert.strictEqual(asked.id, "ask:post:sent")
              const waiting = yield* runWhen(run, (it) => it.waits.length > 0)
              assert.isFalse(
                waiting.waits.some((wait) => wait._tag === "Confirm"),
                "no card: the write is not sent again",
              )
              assert.lengthOf(yield* commentsPosted, 0)
              yield* answer(run, "post:sent", "sent")
              assert.strictEqual((yield* ended(run)).status, "succeeded")
              assert.lengthOf(yield* commentsPosted, 0)
              const step = yield* core.ReadRunStep({ run, key: "post" })
              assert.strictEqual(step.head.state, "done")
            }),
            home,
          )
        }),
      ),
    TIMEOUT,
  )
})
