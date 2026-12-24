import { coreClient, until } from "@daive/sandbox/testing"
import type { RunSummary } from "@daive/sdk/contracts"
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
  runWhen,
  withHome,
} from "./fixtures/sandbox.ts"

/** Three reviews of a merge request, side by side, by my agent « Review a merge request ». */
const THREE_REVIEWERS: WorkflowDocument = {
  version: 1,
  label: "Three reviewers",
  description: "Three reviews of the merge request, side by side.",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  steps: [
    {
      id: "reviews",
      kind: "parallel",
      branches: [
        { label: "Security", steps: [{ id: "security", kind: "action", action: "agent:review" }] },
        { label: "Tests", steps: [{ id: "tests", kind: "action", action: "agent:review" }] },
        { label: "Clarity", steps: [{ id: "clarity", kind: "action", action: "agent:review" }] },
      ],
    },
  ],
}

/** Asks me only when the reference of the target says `api`. */
const ASK_ABOUT_API: WorkflowDocument = {
  version: 1,
  label: "Ask about the API",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  steps: [
    {
      id: "which",
      kind: "if",
      cases: [
        { when: "target.label:api", steps: [{ id: "asked", kind: "ask", question: "Go on?" }] },
      ],
    },
  ],
}

describe("a workflow in the authored folder", () => {
  it.live(
    "a workflow placed in the folder starts from a merge request",
    () =>
      withHome((home) =>
        onReady(
          Effect.gen(function* () {
            place(yield* homeOf, "three-reviews", THREE_REVIEWERS)
            const run = yield* launch("three-reviews")
            const started = yield* runWhen(run, (it) => it.status !== "queued")
            assert.notInclude(["failed", "interrupted"], started.status)
            assert.deepInclude(
              Object.values(started.targets)
                .flat()
                .map((ref) => ({ kind: ref.kind, id: ref.id })),
              MERGE_REQUEST,
            )
            // Its first review is a run of its own, launched by the workflow on the same merge request.
            const core = yield* coreClient
            const [child] = yield* until(
              core.WatchRuns({ parent: run, limit: 10 }),
              (all: ReadonlyArray<RunSummary>) => all.length > 0,
            )
            assert.strictEqual(child?.subject.name, "review")
          }),
          home,
        ),
      ),
    90_000,
  )

  it.live(
    "a condition reads the fields every kind of target has",
    () =>
      withHome((home) =>
        onReady(
          Effect.gen(function* () {
            place(yield* homeOf, "ask-about-api", ASK_ABOUT_API)
            const run = yield* launch("ask-about-api")
            yield* question(run, "asked")
            // It has no answer of its own: I read it, then go on.
            yield* answer(run, "asked", "go")
            assert.strictEqual((yield* ended(run)).status, "succeeded")
          }),
          home,
        ),
      ),
    90_000,
  )
})
