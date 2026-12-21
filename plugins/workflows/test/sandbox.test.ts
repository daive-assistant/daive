import { sandboxClient } from "@daive/sandbox/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { WorkflowDocument } from "../src/shared/document.ts"
import {
  answer,
  ended,
  headOnDisk,
  homeOf,
  launch,
  MERGE_REQUEST,
  onReady,
  place,
  question,
  withHome,
} from "./fixtures/sandbox.ts"

const REFERENCE = "team/api!42"

/**
 * « Fix until green » on `team/api!42`: I fix (a question here, which I answer once I pushed, so
 * that the test says when « Fix » ends), then it waits for a pipeline of the new commit, until one
 * passes. The filters' grammar has no list of values: `success` or `failed` is written with OR.
 */
const FIX_UNTIL_GREEN: WorkflowDocument = {
  version: 1,
  label: "Fix until green",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  steps: [
    {
      id: "green",
      kind: "repeat",
      until: "ci.pipeline:success",
      upTo: 3,
      steps: [
        {
          id: "fix",
          kind: "ask",
          question: "Push a fix, then go on.",
          choices: [{ name: "pushed", label: "Pushed" }],
        },
        {
          id: "ci",
          kind: "wait",
          until: "target.pipeline:success OR target.pipeline:failed",
          fresh: { field: "pipeline_sha", since: "fix" },
          upTo: "2 hours",
        },
      ],
    },
  ],
}

/** Plays the GitLab sandbox's cue `name` on `team/api!42`. */
const happen = (name: string) =>
  Effect.flatMap(sandboxClient, (sandbox) =>
    sandbox.Happen({ cue: `gitlab/${name}`, args: { reference: REFERENCE } }),
  )

describe("fix-until-green on the fake GitLab", () => {
  it.live(
    "waits for the pipeline of its fix: the old one, finished during « Fix », is not it",
    () =>
      withHome((home) =>
        onReady(
          Effect.gen(function* () {
            const at = yield* homeOf
            place(at, "fix-until-green", FIX_UNTIL_GREEN)
            // A pipeline runs on the head commit as it starts.
            yield* happen("pipeline-runs")
            const run = yield* launch("fix-until-green")

            // First turn: « Fix » began on the commit of the pipeline that runs.
            yield* question(run, "green[1].fix")
            const old = headOnDisk(at, run, "green[1].fix")?.seen?.pipeline_sha
            assert.isString(old)
            // While I fix, the old pipeline passes, and my fix is pushed.
            yield* happen("pipeline-passes")
            yield* happen("commits-pushed")
            yield* answer(run, "green[1].fix", "pushed")

            // The wait reads a green pipeline, of the old commit: it goes on waiting.
            yield* Effect.sleep("2 seconds")
            assert.strictEqual(headOnDisk(at, run, "green[1].ci")?.state, "waiting")
            assert.isUndefined(headOnDisk(at, run, "green[2].fix"))

            // The pipeline of my fix fails: the turn ends, red, and a second one begins.
            yield* happen("pipeline-fails")
            yield* question(run, "green[2].fix")
            assert.strictEqual(headOnDisk(at, run, "green[1].ci")?.state, "done")
            const first = headOnDisk(at, run, "green[2].fix")?.seen?.pipeline_sha
            assert.isString(first)
            assert.notStrictEqual(first, old)

            // Second turn: pushed again, and the new pipeline passes.
            yield* happen("commits-pushed")
            yield* answer(run, "green[2].fix", "pushed")
            yield* happen("pipeline-passes")
            const done = yield* ended(run)
            assert.strictEqual(done.status, "succeeded")
            assert.strictEqual(headOnDisk(at, run, "green")?.state, "done")
            assert.isUndefined(headOnDisk(at, run, "green[3].fix"))
          }),
          home,
        ),
      ),
    120_000,
  )

  it.live(
    "with the laptop closed past Up to, it reads once more and gives up the wait",
    () =>
      withHome((home) =>
        onReady(
          Effect.gen(function* () {
            const at = yield* homeOf
            place(at, "fix-until-green", FIX_UNTIL_GREEN)
            yield* happen("pipeline-runs")
            const run = yield* launch("fix-until-green")
            yield* question(run, "green[1].fix")
            yield* answer(run, "green[1].fix", "pushed")
            yield* Effect.sleep("1 second")
            assert.strictEqual(headOnDisk(at, run, "green[1].ci")?.state, "waiting")

            // Three hours pass while nothing changes: the wait ends unmet, and the next turn begins.
            const sandbox = yield* sandboxClient
            yield* sandbox.Happen({ cue: "core/clock", args: { by: "3 hours" } })
            yield* question(run, "green[2].fix")
            assert.strictEqual(headOnDisk(at, run, "green[1].ci")?.state, "done")
          }),
          home,
        ),
      ),
    120_000,
  )
})
