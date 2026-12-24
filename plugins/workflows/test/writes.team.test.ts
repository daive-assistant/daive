import { coreClient, pluginClient, until } from "@daive/sandbox/testing"
import { newDraftId } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { WorkflowDocument } from "../src/shared/document.ts"
import { WorkflowsPlugin } from "../src/shared/plugin.ts"
import { documentDigest } from "../src/shared/writes.ts"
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
    "asks before each write, every time, unless I allowed it",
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
    "what I allowed leaves without asking, as I approved it; a file changed since asks again",
    () =>
      onReady(
        Effect.gen(function* () {
          const workflows = yield* pluginClient(WorkflowsPlugin)
          const document: WorkflowDocument = { ...ONE_COMMENT, writes: ["gitlab.post_comment"] }
          const home = yield* homeOf

          // A file that allows itself a write, as a `git pull` would bring it: it asks.
          place(home, "pulled", document)
          const pulled = yield* launch("pulled")
          yield* allow(pulled, yield* card(pulled))
          assert.strictEqual((yield* ended(pulled)).status, "succeeded")
          assert.lengthOf(yield* commentsPosted, 1)

          // Approved for another document than the file's: refused. As it is: no card.
          const stale = documentDigest(ONE_COMMENT)
          const refused = yield* Effect.exit(
            workflows.ApproveWrites({ name: "pulled", digest: stale }),
          )
          assert.strictEqual(refused._tag, "Failure")
          yield* workflows.ApproveWrites({ name: "pulled", digest: documentDigest(document) })
          assert.strictEqual((yield* ended(yield* launch("pulled"))).status, "succeeded")
          assert.lengthOf(yield* commentsPosted, 2)

          // A try asks, whatever its draft allows; my save approves it.
          const id = newDraftId(Date.now(), Math.random())
          yield* workflows.OpenBench({ id, from: { _tag: "Nothing" } })
          yield* workflows.WriteBench({ id, document, base: null })
          const tried = yield* launch(id, undefined, true)
          yield* allow(tried, yield* card(tried))
          yield* ended(tried)
          yield* workflows.KeepBench({ id, name: "saved", label: document.label, ask: [] })
          assert.strictEqual((yield* ended(yield* launch("saved"))).status, "succeeded")
          assert.lengthOf(yield* commentsPosted, 4)

          // Changed by hand since: it asks again.
          place(home, "saved", { ...document, label: "Changed" })
          yield* until(workflows.WatchWorkflows(), (all) =>
            all.some((one) => one.name === "saved" && one.document?.label === "Changed"),
          )
          const changed = yield* launch("saved")
          yield* card(changed)
          assert.lengthOf(yield* commentsPosted, 4)
        }),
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
