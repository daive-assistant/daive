import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { coreClient, sandboxClient, until } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  launchableIn,
  type RunSummary,
  subjectKey,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { FOUR_FINDINGS, REVIEW_THEN_QUESTION_NAME } from "../src/sandbox/index.ts"
import { parseDocument, printDocument, type WorkflowDocument } from "../src/shared/document.ts"
import { FIX_ACTION, REVIEW_ACTION, TEMPLATES } from "../src/shared/templates.ts"
import { fitsAfter } from "../src/web/model/fit.ts"
import { gaveOf } from "../src/web/model/then.ts"
import {
  answer,
  ended,
  headOnDisk,
  homeOf,
  launch,
  MERGE_REQUEST,
  offered,
  onReady,
  place,
  question,
  runWhen,
  withHome,
  workflowFile,
} from "./fixtures/sandbox.ts"

const REFERENCE = "team/api!42"

/**
 * « Fix until green » on `team/api!42`, as I try it by hand (not the seeded one): I fix (a question here, which I answer once I pushed, so
 * that the test says when « Fix » ends), then it waits for a pipeline of the new commit, until one
 * passes. The filters' grammar has no list of values: `success` or `failed` is written with OR.
 */
const PUSH_UNTIL_GREEN: WorkflowDocument = {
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
            place(at, "push-until-green", PUSH_UNTIL_GREEN)
            // A pipeline runs on the head commit as it starts.
            yield* happen("pipeline-runs")
            const run = yield* launch("push-until-green")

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
            place(at, "push-until-green", PUSH_UNTIL_GREEN)
            yield* happen("pipeline-runs")
            const run = yield* launch("push-until-green")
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

/** Plays this plugin's cue `name`. */
const cue = (name: string) =>
  Effect.flatMap(sandboxClient, (sandbox) => sandbox.Happen({ cue: `workflows/${name}` }))

/** The first run of `action` (a subject key), once there is one. */
const firstRunOf = (action: string, parent?: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const [run] = yield* until(
      core.WatchRuns({ subject: action, ...(parent === undefined ? {} : { parent }), limit: 10 }),
      (all: ReadonlyArray<RunSummary>) => all.length > 0,
    )
    if (run === undefined) return yield* Effect.die("no run")
    return run.id
  })

const TIMEOUT = 120_000

describe("the workflows' sandbox entry", () => {
  it.live(
    "ready writes the two templates as mine, and the agents they call: both offered with no problem",
    () =>
      withHome((home) =>
        onReady(
          Effect.gen(function* () {
            const at = yield* homeOf
            for (const template of TEMPLATES) {
              const file = readFileSync(workflowFile(at, template.id), "utf8")
              assert.strictEqual(file, printDocument(template.document))
              assert.deepStrictEqual(parseDocument(file), template.document)
              yield* offered(template.id)
            }
            for (const agent of ["review-for-correctness", "fix-findings"]) {
              assert.isTrue(existsSync(join(at, "authored", "agents", `${agent}.json`)))
            }
          }),
          home,
        ),
      ),
    TIMEOUT,
  )

  it.live(
    "review-done leaves a finished review with 4 findings, and Then proposes « Fix the findings »",
    () =>
      withHome((home) =>
        onReady(
          Effect.gen(function* () {
            yield* cue("review-done")
            // The cue gives its hand back once the review ended: read once, it has.
            const id = yield* firstRunOf(REVIEW_ACTION)
            const run = yield* runWhen(id, () => true)
            assert.strictEqual(run.status, "succeeded")
            assert.deepStrictEqual(
              Object.values(run.targets)
                .flat()
                .map((ref) => ({ kind: ref.kind, id: ref.id })),
              [MERGE_REQUEST],
            )
            assert.deepStrictEqual(run.outputs.findings, FOUR_FINDINGS)

            // What `Then` shows, from the run and the catalog, as its dialog computes it.
            const core = yield* coreClient
            const catalog = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
              it.launchables.some((one) => subjectKey(one.subject) === FIX_ACTION),
            )
            const specs = run.declared ?? launchableIn(catalog, run.subject)?.outputs ?? []
            const gave = gaveOf(run.outputs, specs)
            assert.deepInclude(gave, {
              name: "findings",
              type: specs.find((one) => one.name === "findings")?.type ?? "string",
              count: 4,
            })
            const [first] = fitsAfter(gave, MERGE_REQUEST.kind, catalog.launchables)
            assert.strictEqual(first?.action, FIX_ACTION)
            assert.isTrue(first?.ready)
            assert.deepStrictEqual(first?.launchable.label, { literal: "Fix the findings" })
            assert.deepStrictEqual(first?.inputs, [
              { input: "findings", taken: "findings", candidates: [], needed: true },
            ])
          }),
          home,
        ),
      ),
    TIMEOUT,
  )

  it.live(
    "workflow-question writes a workflow as mine, launches it, and its question waits for me",
    () =>
      withHome((home) =>
        onReady(
          Effect.gen(function* () {
            yield* cue("workflow-question")
            const run = yield* firstRunOf(`workflow:${REVIEW_THEN_QUESTION_NAME}`)
            yield* question(run, "fix-now")
            yield* answer(run, "fix-now", "later")
            assert.strictEqual((yield* ended(run)).status, "succeeded")
          }),
          home,
        ),
      ),
    TIMEOUT,
  )

  it.live(
    "workflow-cut leaves three reviews at work: a restart cuts them, and the workflow, reattached, asks once",
    () =>
      withHome((home) =>
        Effect.gen(function* () {
          const run = yield* onReady(
            Effect.gen(function* () {
              yield* cue("workflow-cut")
              const id = yield* firstRunOf("workflow:three-reviewers")
              const core = yield* coreClient
              yield* until(
                core.WatchRuns({ parent: id, limit: 10 }),
                (all: ReadonlyArray<RunSummary>) =>
                  all.length === 3 && all.every((one) => one.status === "running"),
              )
              return id
            }),
            home,
          )
          yield* onReady(
            Effect.gen(function* () {
              // The restart cut its children, never the workflow: it waited, it is reattached, and
              // it asks on its own, without my Resume.
              const core = yield* coreClient
              const cut = yield* until(
                core.WatchRuns({ parent: run, limit: 10 }),
                (all: ReadonlyArray<RunSummary>) => all.length === 3,
              )
              assert.isTrue(cut.every((one) => one.status === "interrupted"))
              const asked = yield* question(run, "$cut")
              assert.strictEqual(asked.id, "ask:$cut")
              // One question for the three: no step of the workflow asks anything else.
              const asking = yield* runWhen(run, (it) => it.waits.length > 0)
              assert.lengthOf(asking.waits, 1)
              assert.strictEqual(asking.status, "waiting")
            }),
            home,
          )
        }),
      ),
    TIMEOUT,
  )
})
