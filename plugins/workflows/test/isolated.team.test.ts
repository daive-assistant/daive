import type { Reuse } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { WorkflowDocument } from "../src/shared/document.ts"
import {
  answer,
  ended,
  homeOf,
  launch,
  MERGE_REQUEST,
  onReady,
  place,
  question,
} from "./fixtures/sandbox.ts"

/**
 * Two tries of a workflow placed `Isolated` on the branch of its merge request, the second
 * started again from the first with nothing adopted: both find the same copy of the repository
 * (a real one, in the sandbox's temporary home), never a second one.
 */
const ISOLATED: WorkflowDocument = {
  version: 1,
  label: "In its own copy",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  placement: { _tag: "Isolated", branch: "target" },
  steps: [
    {
      id: "done",
      kind: "ask",
      question: "Done?",
      choices: [{ name: "yes", label: "Yes" }],
    },
  ],
}

const from = (run: string): Reuse => ({ run, adopt: {}, until: null, items: null })

describe("an Isolated workflow tried twice", () => {
  it.live(
    "finds the same copy, with no adoption",
    () =>
      onReady(
        Effect.gen(function* () {
          const home = yield* homeOf
          place(home, "isolated", ISOLATED)
          // The second keeps the first's answer: it asks nothing.
          const tried = (reuse?: Reuse) =>
            Effect.gen(function* () {
              const run = yield* launch("isolated", reuse)
              if (reuse === undefined) {
                yield* question(run, "done")
                yield* answer(run, "done", "yes")
              }
              const end = yield* ended(run)
              assert.strictEqual(end.status, "succeeded", JSON.stringify(end.error))
              return end
            })
          const one = yield* tried()
          const two = yield* tried(from(one.id))
          assert.notStrictEqual(one.placement.checkout?._tag, "Main", JSON.stringify(one.placement))
          assert.strictEqual(two.placement.path, one.placement.path)
        }),
      ),
    180_000,
  )
})
