import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { WorkflowDocument } from "../src/shared/document.ts"
import {
  allow,
  answer,
  card,
  commentsPosted,
  ended,
  homeOf,
  launch,
  onReady,
  place,
  question,
  remove,
  withHome,
} from "./fixtures/sandbox.ts"

/** A question, then a comment on the merge request once I said yes. */
const ASK_THEN_POST: WorkflowDocument = {
  version: 1,
  label: "Ask, then comment",
  bindings: [{ kind: "gitlab.merge_request" }],
  steps: [
    {
      id: "go",
      kind: "ask",
      question: "Comment on it?",
      choices: [
        { name: "yes", label: "Yes" },
        { name: "no", label: "No" },
      ],
    },
    {
      id: "post",
      kind: "function",
      function: "gitlab.post_comment",
      inputs: { body: "After my yes." },
    },
  ],
}

const TIMEOUT = 90_000

/** Launches `name`, then stops the server once it asks `go`: the run's id. */
const askedThenClosed = (home: string, name: string) =>
  onReady(
    Effect.gen(function* () {
      place(yield* homeOf, name, ASK_THEN_POST)
      const run = yield* launch(name)
      yield* question(run, "go")
      return run
    }),
    home,
  )

/** On the same home started again: I answer, the comment asks once, leaves once. */
const answeredAfterRestart = (home: string, run: string) =>
  onReady(
    Effect.gen(function* () {
      // The question is kept across the restart.
      yield* question(run, "go")
      yield* answer(run, "go", "yes")
      const write = yield* card(run)
      yield* allow(run, write)
      assert.strictEqual((yield* ended(run)).status, "succeeded")
      const posted = yield* commentsPosted
      assert.lengthOf(posted, 1, "what follows the question starts once")
    }),
    home,
  )

describe("a workflow across a restart", () => {
  it.live(
    "asked, closed, answered once reopened on the same home: what follows starts once",
    () =>
      withHome((home) =>
        Effect.gen(function* () {
          const run = yield* askedThenClosed(home, "ask-then-post")
          yield* answeredAfterRestart(home, run)
        }),
      ),
    TIMEOUT,
  )

  it.live(
    "the same, with the workflow deleted in between: its run goes on from its frozen copy",
    () =>
      withHome((home) =>
        Effect.gen(function* () {
          const run = yield* askedThenClosed(home, "ask-then-post")
          remove(home, "ask-then-post")
          yield* answeredAfterRestart(home, run)
        }),
      ),
    TIMEOUT,
  )
})
