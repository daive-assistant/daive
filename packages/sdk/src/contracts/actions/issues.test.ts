import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { fixCi, input, kinds, launchable, launchables, MR, review } from "../launch/testFixtures.ts"
import { literal } from "../values/Text.ts"
import { ActionDef, type Launchable, launchableOfAction } from "./Action.ts"
import { launchableIssues } from "./issues.ts"

const issuesOf = (
  subject: Launchable,
  more: Partial<Parameters<typeof launchableIssues>[1]> = {},
) => launchableIssues(subject, { kinds, ...more }).map((issue) => `${issue.code}@${issue.at ?? ""}`)

describe("launchableIssues", () => {
  it("finds nothing wrong with sound definitions", () => {
    for (const one of launchables) {
      assert.deepStrictEqual(issuesOf(one), [], String(one.label))
    }
  })

  it("checks names, duplicates and defaults", () => {
    const named = launchable("named", {
      inputs: [
        input("Bad", "string"),
        input("daive_x", "string"),
        input("ok", "number", { default: "two" }),
        input("ok", "string"),
      ],
      outputs: [
        { name: "out", type: "string", label: literal("out"), description: "" },
        { name: "out", type: "string", label: literal("out"), description: "" },
      ],
    })
    assert.deepStrictEqual(issuesOf(named), [
      "core.def.inputNameInvalid@inputs.0.name",
      "core.def.inputNameInvalid@inputs.1.name",
      "core.def.defaultInvalid@inputs.2.default",
      "core.def.inputDuplicate@inputs.3.name",
      "core.def.outputDuplicate@outputs.1.name",
    ])
  })

  it("checks the form of its output", () => {
    assert.deepStrictEqual(issuesOf(launchable("texted", { output: { form: "text" } })), [
      "core.output.textShape@output",
    ])
    assert.deepStrictEqual(issuesOf(launchable("fielded", { output: { form: "fields" } })), [
      "core.output.fieldsEmpty@output",
    ])
  })

  it("checks bindings against the registered kinds and their fields", () => {
    const bound = launchable("bound", {
      inputs: [input("iid", "number"), input("jobs", "string"), input("who", "string")],
      bindings: [
        {
          kind: MR,
          inputs: {
            iid: { from: "target", field: "iid" },
            jobs: { from: "target", field: "failed_jobs" },
            nope: { from: "value", value: 1 },
            who: { from: "target", field: "author" },
          },
          recommendAt: ["merged"],
        },
        { kind: MR },
        { kind: "tracker.project" },
        { kind: "*", inputs: { who: { from: "target", field: "iid" } } },
      ],
    })
    assert.deepStrictEqual(issuesOf(bound), [
      "core.binding.typeMismatch@bindings.0.inputs.jobs",
      "core.binding.inputUnknown@bindings.0.inputs.nope",
      "core.binding.fieldUnknown@bindings.0.inputs.who.field",
      "core.binding.stageUnknown@bindings.0.recommendAt.0",
      "core.binding.kindDuplicate@bindings.1.kind",
      "core.binding.kindUnknown@bindings.2.kind",
      "core.binding.wildcardField@bindings.3.inputs.who.field",
    ])
  })

  it("counts the kind of a plugin the project lacks as unknown", () => {
    assert.deepStrictEqual(issuesOf(fixCi, { kinds: kinds.filter((k) => k.kind !== MR) }), [
      "core.binding.kindUnknown@bindings.0.kind",
    ])
  })

  it("checks what fills an input against its type: the target, a workspace field, a value", () => {
    const sourced = launchable("sourced", {
      inputs: [
        input("mr", { target: "tracker.issue" }),
        input("any", { target: "*" }),
        input("count", "number"),
        input("depth", "number"),
        input("title", "string"),
      ],
      bindings: [
        {
          kind: MR,
          inputs: {
            mr: { from: "target" },
            any: { from: "target" },
            count: { from: "workspace", field: "path" },
            depth: { from: "value", value: "deep" },
            title: { from: "target", field: "title" },
          },
        },
        // On any kind: the target as itself, and the fields every kind has.
        {
          kind: "*",
          inputs: { any: { from: "target" }, title: { from: "target", field: "title" } },
        },
      ],
    })
    assert.deepStrictEqual(issuesOf(sourced), [
      "core.binding.typeMismatch@bindings.0.inputs.mr",
      "core.binding.typeMismatch@bindings.0.inputs.count",
      "core.binding.typeMismatch@bindings.0.inputs.depth",
    ])
    assert.deepStrictEqual(issuesOf(review), [])
  })

  it("checks a pick and the placement's inputs, the action's and a binding's own", () => {
    const odd = launchable("odd", {
      inputs: [
        input("iid", { list: "number" }),
        input("count", "number"),
        input("picked", "number"),
      ],
      bindings: [
        {
          kind: MR,
          inputs: {
            iid: { from: "target", field: "iid", pick: true },
            picked: { from: "target", field: "threads", pick: true },
          },
          placement: { _tag: "Isolated", name: "nowhere" },
        },
      ],
      placement: { _tag: "Isolated", name: "count", base: "missing", when: "count" },
    })
    assert.deepStrictEqual(issuesOf(odd), [
      "core.placement.inputUnknown@placement.name",
      "core.placement.inputUnknown@placement.base",
      "core.placement.whenUnknown@placement.when",
      "core.binding.pickNeedsList@bindings.0.inputs.iid.pick",
      "core.binding.typeMismatch@bindings.0.inputs.picked",
      "core.placement.inputUnknown@bindings.0.placement.name",
    ])
  })
})

describe("an input under More", () => {
  it("decodes, passes the catalog's checks and keeps its mark", () => {
    const def = Schema.decodeUnknownSync(ActionDef)({
      name: "new",
      label: { literal: "Loop" },
      description: { literal: "Again until it is true." },
      inputs: [
        { name: "goal", type: "text", label: { literal: "Goal" } },
        { name: "rounds", type: "number", label: { literal: "Rounds" }, default: 20, more: true },
      ],
      outputs: [],
      bindings: [],
      effects: "local",
      issues: [],
    })
    const loop = launchableOfAction("loop", def)
    assert.deepStrictEqual(issuesOf(loop), [])
    assert.deepStrictEqual(
      loop.inputs.map((one) => one.more),
      [undefined, true],
    )
  })

  it("is only ever true", () => {
    const decode = Schema.decodeUnknownExit(ActionDef)
    const def = (more: unknown) => ({
      name: "new",
      label: { literal: "Loop" },
      description: { literal: "" },
      inputs: [{ name: "rounds", type: "number", label: { literal: "Rounds" }, more }],
      outputs: [],
      bindings: [],
      effects: "local",
      issues: [],
    })
    assert.isTrue(decode(def(false))._tag === "Failure")
    assert.isTrue(decode(def(true))._tag === "Success")
  })
})
