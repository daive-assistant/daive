import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  type Binding,
  effectiveBindings,
  type Launchable,
  needsNoTarget,
  PlacementRule,
} from "../actions/Action.ts"
import { launchableIssues } from "../actions/issues.ts"
import { NO_CHOICES } from "./Launch.ts"
import { bindingFor, plan } from "./plan.ts"
import { input, kinds, launchable, MR, mr42, planInput, WS, wsApi } from "./testFixtures.ts"

/** An action that works in no workspace (`PlacementRule.NoWorkspace`). */
const outside = (options: Partial<Launchable> = {}) =>
  launchable("outside", { placement: { _tag: "NoWorkspace" }, ...options })

const onMr: Binding = { kind: MR, inputs: { title: { from: "target", field: "title" } } }

describe("an action that works in no workspace", () => {
  it("is a placement, and has no implicit workspace to be launched on", () => {
    const rule = { _tag: "NoWorkspace" } as const
    assert.deepStrictEqual(Schema.decodeUnknownSync(PlacementRule)(rule), rule)
    assert.deepStrictEqual(effectiveBindings(outside()), [])
    assert.isTrue(needsNoTarget(outside()))
    assert.isFalse(needsNoTarget(outside({ bindings: [onMr] })))
    assert.isFalse(needsNoTarget(launchable("here")))
    // Not even by a binding on any kind.
    const any = outside({ bindings: [{ kind: "*" }] })
    assert.isTrue(needsNoTarget(any))
    assert.isUndefined(bindingFor(any, WS))
    assert.isDefined(bindingFor(any, MR))
  })

  it("is launched on nothing, asking for neither a target nor a workspace", () => {
    const planned = plan(planInput(outside(), []))
    assert.deepStrictEqual(planned.needs, [])
    assert.deepStrictEqual(planned.placement, { workspace: null, checkout: null, path: "" })
    assert.deepStrictEqual(planned.request, {
      subject: outside().subject,
      targets: {},
      inputs: {},
      workspace: null,
      seen: planned.seen ?? "",
    })
    // Whatever workspaces there are: what was seen does not move with them.
    assert.strictEqual(plan(planInput(outside(), [], { workspaces: [] })).seen, planned.seen)
    // A session's launch names its own workspace by default: it is not used.
    const [api] = planInput(outside(), []).workspaces
    const named = { ...NO_CHOICES, workspace: api?.id ?? "api" }
    assert.deepStrictEqual(plan(planInput(outside(), [], { choices: named })), planned)
  })

  it("still asks for the inputs it needs", () => {
    const asks = outside({ inputs: [input("since", "string")] })
    assert.deepStrictEqual(
      plan(planInput(asks, [])).needs.map((need) => need._tag),
      ["Input"],
    )
    const given = plan(
      planInput(asks, [], { choices: { ...NO_CHOICES, inputs: { since: "7 days" } } }),
    )
    assert.deepStrictEqual(given.request?.inputs, { since: "7 days" })
  })

  it("is launched on a target of its kinds without the target's workspace", () => {
    const mr = outside({ inputs: [input("title", "string")], bindings: [onMr] })
    const planned = plan(
      planInput(mr, [{ ...mr42, workspace: { _tag: "Pick", options: [], linked: [] } }]),
    )
    assert.deepStrictEqual(planned.needs, [])
    assert.isNull(planned.placement?.workspace)
    assert.strictEqual(planned.inputs[0]?.value, mr42.title)
    // On nothing, it waits for one.
    assert.deepStrictEqual(
      plan(planInput(mr, [])).needs.map((need) => need._tag),
      ["Target"],
    )
  })

  it("is not offered on a workspace", () => {
    for (const one of [outside(), outside({ bindings: [{ kind: "*" }] })]) {
      assert.deepStrictEqual(
        plan(planInput(one, [wsApi])).needs.map((need) => need._tag),
        ["NotOffered"],
      )
    }
  })
})

describe("what contradicts working in no workspace", () => {
  const issuesOf = (one: Launchable, withoutWorkspace = true) =>
    launchableIssues(one, { kinds, withoutWorkspace }).map((issue) => issue.at)

  it("is said at its place, never left out in silence", () => {
    assert.deepStrictEqual(issuesOf(outside()), [])
    assert.deepStrictEqual(issuesOf(outside(), false), ["placement"])
    const cases: ReadonlyArray<readonly [string, Partial<Launchable>]> = [
      ["workspaces", { workspaces: [{ repo: null, name: "api" }] }],
      ["bindings.0.kind", { bindings: [{ kind: WS }] }],
      ["bindings.0.placement", { bindings: [{ kind: MR, placement: { _tag: "TargetBranch" } }] }],
      [
        "bindings.0.inputs.repo",
        {
          inputs: [input("repo", "path")],
          bindings: [{ kind: MR, inputs: { repo: { from: "workspace", field: "path" } } }],
        },
      ],
    ]
    for (const [at, options] of cases) assert.deepStrictEqual(issuesOf(outside(options)), [at])
  })
})
