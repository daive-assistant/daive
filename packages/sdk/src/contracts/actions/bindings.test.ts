import { assert, describe, it } from "@effect/vitest"
import type { FieldInfo, TargetKindInfo } from "../targets/Target.ts"
import type { Binding } from "./Action.ts"
import {
  bindingOfKind,
  bindingsWithFilter,
  bindingsWithInputRenamed,
  bindingsWithKind,
  bindingsWithoutInput,
  bindingsWithoutKind,
  bindingsWithSource,
  bindingsWithStage,
  bindingsWithView,
  guessSource,
  offeredKinds,
  recommendable,
  recommendsAnywhere,
  sourceKey,
  sourceOfKey,
  strayFilters,
  strayInputs,
  strayStages,
  strayViews,
} from "./bindings.ts"
import type { InputSpec } from "./Specs.ts"

const field = (name: string, type: FieldInfo["type"]): FieldInfo => ({
  name,
  type,
  label: { literal: name },
  description: name,
  trust: "own",
  lazy: false,
  builtin: false,
})

const stage = (id: string) => ({
  id,
  label: { literal: id },
  rule: { literal: "" },
  tone: "neutral" as const,
})

const kindOf = (kind: string, plugin: string, more: Partial<TargetKindInfo> = {}) =>
  ({
    kind,
    plugin,
    label: { literal: kind },
    plural: { literal: `${kind}s` },
    fields: [],
    stages: [],
    hasBranch: false,
    parses: false,
    events: [],
    views: [],
    ...more,
  }) satisfies TargetKindInfo

const mergeRequest = kindOf("gitlab.merge_request", "gitlab", {
  fields: [field("iid", "number"), field("source_branch", "branch"), field("url", "url")],
  stages: [stage("conflicts"), stage("ready"), stage("inProgress")],
  hasBranch: true,
})
const workspace = kindOf("workspace", "core")
const worktree = kindOf("worktree", "core")

const input = (name: string, type: InputSpec["type"]): InputSpec => ({
  name,
  type,
  label: { literal: name },
})

const inputs = [input("iid", "number"), input("branch", "branch"), input("note", "string")]

describe("the bindings an editor changes", () => {
  it("guess each input's field when a kind is switched on, and drop it when off", () => {
    const on = bindingsWithKind([], inputs, mergeRequest, true)
    assert.deepStrictEqual(on, [
      {
        kind: "gitlab.merge_request",
        inputs: {
          iid: { from: "target", field: "iid" },
          branch: { from: "target", field: "source_branch" },
        },
      },
    ])
    assert.strictEqual(bindingsWithKind(on, inputs, mergeRequest, true), on)
    assert.deepStrictEqual(bindingsWithKind(on, inputs, mergeRequest, false), [])
    assert.deepStrictEqual(bindingsWithKind([], [], workspace, true), [{ kind: "workspace" }])
  })

  it("guess the target itself, an alias, the URL and a workspace field", () => {
    assert.deepStrictEqual(guessSource(mergeRequest, input("mr", { target: "*" })), {
      from: "target",
    })
    assert.deepStrictEqual(guessSource(mergeRequest, input("link", "url")), {
      from: "target",
      field: "url",
    })
    assert.deepStrictEqual(guessSource(mergeRequest, input("remote", "string")), {
      from: "workspace",
      field: "remote",
    })
    assert.isUndefined(guessSource(mergeRequest, input("ticket", "string")))
  })

  it("set a source, and back to typed at launch, without empty records", () => {
    const bound: ReadonlyArray<Binding> = [{ kind: "gitlab.merge_request" }]
    const set = bindingsWithSource(bound, "gitlab.merge_request", "iid", {
      from: "target",
      field: "iid",
    })
    assert.deepStrictEqual(bindingOfKind(set, "gitlab.merge_request")?.inputs, {
      iid: { from: "target", field: "iid" },
    })
    assert.deepStrictEqual(bindingsWithSource(set, "gitlab.merge_request", "iid", null), bound)
  })

  it("follow an input renamed or removed", () => {
    const on = bindingsWithKind([], inputs, mergeRequest, true)
    const renamed = bindingsWithInputRenamed(on, "iid", "number")
    assert.deepStrictEqual(renamed[0]?.inputs?.number, { from: "target", field: "iid" })
    assert.isUndefined(renamed[0]?.inputs?.iid)
    const removed = bindingsWithoutInput(bindingsWithoutInput(on, "iid"), "branch")
    assert.deepStrictEqual(removed, [{ kind: "gitlab.merge_request" }])
  })

  it("keep the stages in the kind's order, and drop an empty list", () => {
    const order = mergeRequest.stages.map((one) => one.id)
    const bound: ReadonlyArray<Binding> = [{ kind: "gitlab.merge_request" }]
    const two = bindingsWithStage(
      bindingsWithStage(bound, "gitlab.merge_request", "inProgress", order),
      "gitlab.merge_request",
      "conflicts",
      order,
    )
    assert.deepStrictEqual(two[0]?.recommendAt, ["conflicts", "inProgress"])
    const none = bindingsWithStage(
      bindingsWithStage(two, "gitlab.merge_request", "conflicts", order),
      "gitlab.merge_request",
      "inProgress",
      order,
    )
    assert.deepStrictEqual(none, bound)
  })

  it("keep the views in the kind's order, drop an empty list, and tell those gone", () => {
    const kind = {
      ...mergeRequest,
      views: [
        { id: "mine", label: { literal: "Mine" }, stages: [] },
        { id: "backend", label: { literal: "Backend" }, stages: [], custom: true },
      ],
    }
    const order = kind.views.map((one) => one.id)
    const bound: ReadonlyArray<Binding> = [{ kind: "gitlab.merge_request" }]
    const two = bindingsWithView(
      bindingsWithView(bound, "gitlab.merge_request", "backend", order),
      "gitlab.merge_request",
      "mine",
      order,
    )
    assert.deepStrictEqual(two[0]?.recommendIn, ["mine", "backend"])
    assert.deepStrictEqual(
      bindingsWithView(
        bindingsWithView(two, "gitlab.merge_request", "mine", order),
        "gitlab.merge_request",
        "backend",
        order,
      ),
      bound,
    )
    assert.deepStrictEqual(
      strayViews([{ kind: "gitlab.merge_request", recommendIn: ["backend", "gone"] }], [kind]),
      [{ kind: "gitlab.merge_request", view: "gone" }],
    )
  })

  it("keep the filters in the kind's order, drop an empty list, and tell those gone", () => {
    const kind = {
      ...mergeRequest,
      filters: [
        { id: "f1", label: { literal: "Backend" } },
        { id: "f2", label: { literal: "Large" } },
      ],
    }
    const order = kind.filters.map((one) => one.id)
    const bound: ReadonlyArray<Binding> = [{ kind: "gitlab.merge_request" }]
    const two = bindingsWithFilter(
      bindingsWithFilter(bound, "gitlab.merge_request", "f2", order),
      "gitlab.merge_request",
      "f1",
      order,
    )
    assert.deepStrictEqual(two[0]?.recommendWhen, ["f1", "f2"])
    assert.isTrue(recommendsAnywhere(two[0] ?? { kind: "x" }))
    assert.deepStrictEqual(
      bindingsWithFilter(
        bindingsWithFilter(two, "gitlab.merge_request", "f1", order),
        "gitlab.merge_request",
        "f2",
        order,
      ),
      bound,
    )
    assert.isFalse(recommendsAnywhere(bound[0] ?? { kind: "x" }))
    assert.deepStrictEqual(
      strayFilters([{ kind: "gitlab.merge_request", recommendWhen: ["f1", "gone"] }], [kind]),
      [{ kind: "gitlab.merge_request", filter: "gone" }],
    )
  })

  it("offer a recommendation on a kind with stages, views or filters, or once it recommends", () => {
    const bare = { ...mergeRequest, stages: [], views: [] }
    const binding: Binding = { kind: "gitlab.merge_request" }
    assert.isFalse(recommendable(binding, [bare]))
    assert.isTrue(recommendable(binding, [{ ...bare, filters: [] }]))
    assert.isTrue(recommendable({ ...binding, recommendWhen: ["f1"] }, [bare]))
    assert.isTrue(recommendable(binding, [mergeRequest]))
  })

  it("tell the stages and inputs no longer declared", () => {
    const bound: ReadonlyArray<Binding> = [
      {
        kind: "gitlab.merge_request",
        recommendAt: ["ready", "gone"],
        inputs: { old: { from: "target" } },
      },
    ]
    assert.deepStrictEqual(strayStages(bound, [mergeRequest]), [
      { kind: "gitlab.merge_request", stage: "gone" },
    ])
    assert.deepStrictEqual(strayInputs(bound[0] as Binding, inputs), ["old"])
  })

  it("offer the plugins' kinds first, the workspace, and a worktree only when bound", () => {
    const kinds = [worktree, workspace, mergeRequest]
    assert.deepStrictEqual(
      offeredKinds(kinds, []).map((one) => one.kind),
      ["gitlab.merge_request", "workspace"],
    )
    assert.deepStrictEqual(
      offeredKinds(kinds, [{ kind: "worktree" }]).map((one) => one.kind),
      ["gitlab.merge_request", "workspace", "worktree"],
    )
    assert.deepStrictEqual(bindingsWithoutKind([{ kind: "worktree" }], "worktree"), [])
  })

  it("read a source as a select's value and back", () => {
    for (const source of [
      { from: "target" as const },
      { from: "target" as const, field: "iid" },
      { from: "workspace" as const, field: "path" as const },
    ]) {
      assert.deepStrictEqual(sourceOfKey(sourceKey(source)), source)
    }
    assert.strictEqual(sourceKey(undefined), "")
    assert.isNull(sourceOfKey(""))
    // A fixed value is not offered: kept as it is, and a pick stays with its field.
    const fixed = { from: "value" as const, value: 3 }
    assert.strictEqual(sourceKey(fixed), "other:value")
    assert.deepStrictEqual(sourceOfKey(sourceKey(fixed), fixed), fixed)
    const picked = { from: "target" as const, field: "threads", pick: true }
    assert.deepStrictEqual(sourceOfKey(sourceKey(picked), picked), picked)
  })
})
