import {
  type ActionDef,
  literal,
  type ProjectVariable,
  UNTRUSTED_NOTICE,
} from "@daive/sdk/contracts"
import type { Catalog } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { FIX_THE_PIPELINE } from "../src/sandbox/index.ts"
import type { AgentStore } from "../src/server/application/AgentStore.ts"
import { subagentSideOf } from "../src/server/application/subagentSide.ts"
import { actionDefOf } from "../src/server/domain/agent.ts"
import type { AgentDocument } from "../src/shared/document.ts"
import type { AgentEntry } from "../src/shared/rpcs.ts"
import { subagentStandingOf } from "../src/shared/subagent.ts"

const entryOf = (document: AgentDocument, issues: AgentEntry["issues"] = []): AgentEntry => ({
  name: document.name,
  document,
  issues,
  digest: "digest",
  file: `/project/agents/${document.name}.json`,
  updatedAt: 0,
})

/** A store that holds `entries`, read only. */
const storeOf = (entries: ReadonlyArray<AgentEntry>) =>
  ({
    get: (name: string) => Effect.succeed(entries.find((one) => one.name === name)),
  }) as unknown as AgentStore["Service"]

/** A catalog that gives one variable, which a colleague changed. */
const catalog = {
  changes: Stream.make({
    variables: [
      {
        name: "team",
        description: "",
        type: "string",
        value: "platform",
        approved: false,
        digest: "d",
      } satisfies ProjectVariable,
    ],
  }),
} as unknown as Catalog["Service"]

const defOf = (entry: AgentEntry): ActionDef => {
  const def = actionDefOf(entry)
  if (def === null) throw new Error("no definition")
  return def
}

describe("an agent as a subagent", () => {
  it("is offered on the kinds it is bound to, unless a required input has no source", () => {
    assert.deepStrictEqual(subagentStandingOf(FIX_THE_PIPELINE), {
      _tag: "Offered",
      kinds: ["gitlab.merge_request"],
    })
    const typed: AgentDocument = {
      ...FIX_THE_PIPELINE,
      inputs: [
        ...FIX_THE_PIPELINE.inputs,
        { name: "reason", type: "string", label: literal("Reason") },
      ],
    }
    assert.deepStrictEqual(subagentStandingOf(typed), { _tag: "Unsourced", input: "reason" })
    // A default fills it, as an input that is not required needs nothing.
    const defaulted: AgentDocument = {
      ...typed,
      inputs: typed.inputs.map((one) => (one.name === "reason" ? { ...one, default: "" } : one)),
    }
    assert.strictEqual(subagentStandingOf(defaulted)._tag, "Offered")
    // Bound to nothing, it works on a workspace.
    assert.deepStrictEqual(subagentStandingOf({ ...FIX_THE_PIPELINE, inputs: [], bindings: [] }), {
      _tag: "Offered",
      kinds: ["workspace"],
    })
  })

  it.effect("looks as its file says, from the store, and is not offered with problems", () =>
    Effect.gen(function* () {
      const entry = entryOf(FIX_THE_PIPELINE)
      const side = subagentSideOf(storeOf([entry]), catalog)
      assert.deepStrictEqual(yield* side.look(defOf(entry)), {
        label: "Fix the pipeline",
        description: FIX_THE_PIPELINE.description,
        effort: "medium",
        maxTurns: 30,
      })
      const broken = entryOf(FIX_THE_PIPELINE, [{ code: "agents.issue.x" }])
      assert.isNull(yield* subagentSideOf(storeOf([broken]), catalog).look(defOf(entry)))
      assert.isNull(yield* subagentSideOf(storeOf([]), catalog).look(defOf(entry)))
    }),
  )

  it.effect("is told its instructions with the inputs read on its target, fenced as a run's", () =>
    Effect.gen(function* () {
      const entry = entryOf(FIX_THE_PIPELINE)
      const side = subagentSideOf(storeOf([entry]), catalog)
      const text = yield* side.brief(defOf(entry), [
        {
          name: "mr",
          value: { kind: "gitlab.merge_request", id: "1042", label: "team/api!42" },
          source: "target",
          trust: "own",
        },
        { name: "branch", value: "fix-login-redirect", source: "target", trust: "own" },
      ])
      assert.isTrue(
        text.startsWith("The pipeline of team/api!42 failed on branch fix-login-redirect."),
        text,
      )
      const gone = yield* Effect.flip(subagentSideOf(storeOf([]), catalog).brief(defOf(entry), []))
      assert.strictEqual(gone._tag, "RunFailed")
    }),
  )

  it.effect("reads the variables of the project, fenced until I approved them", () =>
    Effect.gen(function* () {
      const reading = (name: string) =>
        entryOf({ ...FIX_THE_PIPELINE, inputs: [], instructions: `Ask {{ vars.${name} }}` })
      const [there, gone] = [reading("team"), reading("gone")]
      assert.deepStrictEqual(defOf(there).variables, ["team"])
      const text = yield* subagentSideOf(storeOf([there]), catalog).brief(defOf(there), [])
      assert.include(text, UNTRUSTED_NOTICE)
      assert.include(text, "platform")
      const missing = yield* Effect.flip(
        subagentSideOf(storeOf([gone]), catalog).brief(defOf(gone), []),
      )
      assert.include(JSON.stringify(missing.message), "core.variables.issue.unknown")
    }),
  )
})
