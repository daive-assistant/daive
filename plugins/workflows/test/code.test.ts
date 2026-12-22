import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import { isEnded, type Run } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { WorkflowDocument } from "../src/shared/document.ts"
import { ended, homeOf, launch, MERGE_REQUEST, place, runWhen } from "./fixtures/sandbox.ts"

/** The team's example project: it lists Scripts, which runs a step's code. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

const onTeam = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: TEAM, seed: "ready", vault: "file" })),
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** Reads the merge request, then says what it read: the second code on what the first gave. */
const LAUNCH: WorkflowDocument = {
  version: 1,
  label: "Launch",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  steps: [
    {
      id: "parse",
      kind: "code",
      code: [
        'import { target } from "daive:core"',
        "export default async (input: { label: string }) => ({",
        '  environment: input.label.replace(/[^a-z0-9]+/g, "-"),',
        "  target: target?.label,",
        "})",
      ],
      inputs: { label: "{{ target.label }}" },
      outputs: [
        {
          name: "environment",
          type: "string",
          label: { literal: "Environment" },
          description: "Where.",
        },
      ],
    },
    {
      id: "say",
      kind: "code",
      code: ["export default (input) => ({ said: input.where + ': ' + input.options.join() })"],
      inputs: { where: "{{ parse.environment }}", options: ["one", "{{ parse.environment }}"] },
      outputs: [
        { name: "said", type: "text", label: { literal: "Said" }, description: "The message." },
      ],
    },
  ],
  outputs: { said: "{{ say.said }}" },
}

describe("the code of a step", () => {
  it.live(
    "reads what the steps before gave, and gives its outputs",
    () =>
      onTeam(
        Effect.gen(function* () {
          const core = yield* coreClient
          place(yield* homeOf, "launch", LAUNCH)
          const run = yield* launch("launch")
          const over = yield* ended(run)
          assert.strictEqual(over.status, "succeeded", JSON.stringify(over.error))
          assert.strictEqual(over.outputs.said, "team-api-42: one,team-api-42")
          // Nothing of it became a script, nor an action.
          const { launchables } = yield* until(core.WatchCatalog(), () => true)
          assert.isEmpty(launchables.filter((one) => /parse|say/.test(one.subject.name)))
        }),
      ),
    90_000,
  )

  it.live(
    "fails with what its code threw, and a write of its code asks me",
    () =>
      onTeam(
        Effect.gen(function* () {
          const home = yield* homeOf
          place(home, "throws", {
            ...LAUNCH,
            steps: [
              {
                id: "stop",
                kind: "code",
                code: ['export default () => { throw new Error("No section") }'],
              },
            ],
            outputs: {},
          })
          const thrown = yield* ended(yield* launch("throws"))
          assert.strictEqual(thrown.status, "failed")
          assert.include(JSON.stringify(thrown.error), "No section")

          place(home, "writes", {
            ...LAUNCH,
            steps: [
              {
                id: "post",
                kind: "code",
                code: [
                  'import { target } from "daive:core"',
                  'import { postComment } from "daive:gitlab"',
                  'export default async () => void (await postComment(target, { body: "Hi" }))',
                ],
              },
            ],
            outputs: {},
          })
          const writing = yield* launch("writes")
          const asks = yield* runWhen(
            writing,
            (one: Run) => isEnded(one.status) || one.waits.some((wait) => wait._tag === "Confirm"),
          )
          assert.isTrue(
            asks.waits.some((wait) => wait._tag === "Confirm"),
            JSON.stringify(asks.error),
          )
          yield* (yield* coreClient).StopRun({ id: writing })
        }),
      ),
    90_000,
  )
})
