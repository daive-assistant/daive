import {
  type Binding,
  type LabelledRef,
  type Launchable,
  literal,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  placementWants,
  subagentChoicesOf,
} from "../../../../src/server/sessions/domain/subagents.ts"

const MR: LabelledRef = { kind: "gitlab.merge_request", id: "1042", label: "team/api!42" }
const API: LabelledRef = { kind: WORKSPACE_KIND, id: "api", label: "api" }

const launchable = (
  kind: string,
  name: string,
  bindings: ReadonlyArray<Binding>,
  issues = 0,
): Launchable => ({
  subject: { kind, name },
  digest: name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings,
  placement: { _tag: "Here" },
  effects: "read",
  issues: Array.from({ length: issues }, () => ({ code: "x" })),
})

const names = (choices: ReturnType<typeof subagentChoicesOf>) =>
  choices.map((one) => `${one.launchable.subject.name}@${one.target.id}`)

describe("the subagents a session could be offered", () => {
  const rebase = launchable("agent", "rebase", [{ kind: MR.kind }])
  const review = launchable("agent", "review", [{ kind: MR.kind }])
  const tidy = launchable("agent", "tidy", [])
  const script = launchable("script", "list", [{ kind: MR.kind }])
  const all = [rebase, review, tidy, script]
  const agents = (kind: string) => kind === "agent"

  it("takes the actions of a kind that works as a subagent whose binding takes a target, but its own", () => {
    const choices = subagentChoicesOf(all, agents, [MR], { kind: "agent", name: "review" })
    assert.deepStrictEqual(names(choices), ["rebase@1042"])
  })

  it("takes an action bound to no kind on the session's workspace", () => {
    assert.deepStrictEqual(names(subagentChoicesOf(all, agents, [API], null)), ["tidy@api"])
    assert.deepStrictEqual(names(subagentChoicesOf(all, agents, [MR, API], null)), [
      "rebase@1042",
      "review@1042",
      "tidy@api",
    ])
  })

  it("leaves out an action with issues, and one whose binding names other targets", () => {
    const broken = launchable("agent", "broken", [{ kind: MR.kind }], 1)
    const other = launchable("agent", "other", [{ kind: MR.kind, ids: ["7"] }])
    const mine = launchable("agent", "mine", [{ kind: MR.kind, ids: ["1042"] }])
    assert.deepStrictEqual(names(subagentChoicesOf([broken, other, mine], agents, [MR], null)), [
      "mine@1042",
    ])
  })

  it("prefers a binding of the target's kind to an any-kind one", () => {
    const both = launchable("agent", "both", [
      { kind: "*", role: "any" },
      { kind: MR.kind, role: "mr" },
    ])
    const [choice] = subagentChoicesOf([both], agents, [MR], null)
    assert.strictEqual(choice?.binding.role, "mr")
  })

  it("is offered nothing by a kind that is no subagent, nor on no target", () => {
    assert.deepStrictEqual(names(subagentChoicesOf(all, () => false, [MR], null)), [])
    assert.deepStrictEqual(names(subagentChoicesOf(all, agents, [], null)), [])
  })
})

describe("where an action would work as a run", () => {
  it("wants its target's branch on it, and a worktree of its own apart from Here", () => {
    assert.deepStrictEqual(placementWants({ _tag: "Here" }), { target: false, apart: false })
    assert.deepStrictEqual(placementWants({ _tag: "TargetBranch" }), { target: true, apart: true })
    assert.deepStrictEqual(placementWants({ _tag: "Isolated", branch: "target" }), {
      target: true,
      apart: true,
    })
    assert.deepStrictEqual(placementWants({ _tag: "Isolated", when: "isolated" }), {
      target: false,
      apart: false,
    })
  })
})
