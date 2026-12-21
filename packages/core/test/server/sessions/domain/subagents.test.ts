import {
  type Binding,
  type LabelledRef,
  type Launchable,
  literal,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Arbitrary, Schema } from "effect"
import { SUBAGENT_TEXTS } from "../../../../src/server/sessions/domain/ModelTexts.ts"
import {
  callInputOf,
  type GateState,
  gateOf,
  offeredDigest,
  placementWants,
  STRIPPED_CALL_FIELDS,
  shadowedOf,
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

describe("the gate", () => {
  const state = (more: Partial<GateState> = {}): GateState => ({
    opened: new Set(["rebase", "review"]),
    shadowed: new Set(["review"]),
    offered: new Set(["rebase", "review"]),
    passes: new Set(),
    ...more,
  })
  const call = (input: Record<string, unknown>, fromSubagent = false) => ({ fromSubagent, input })

  it("judges a call in order: not ours, nested, gone, a pass, else a card", () => {
    // No key, a key Daive never gave this process, a key Claude Code shadows: Claude Code decides.
    assert.deepStrictEqual(gateOf(call({}), state()), { _tag: "NotOurs" })
    assert.deepStrictEqual(gateOf(call({ subagent_type: "explore" }), state()), {
      _tag: "NotOurs",
    })
    assert.deepStrictEqual(gateOf(call({ subagent_type: "review" }), state()), {
      _tag: "NotOurs",
    })
    assert.deepStrictEqual(gateOf(call({ subagent_type: "rebase" }, true), state()), {
      _tag: "Deny",
      reason: SUBAGENT_TEXTS.nested,
    })
    assert.deepStrictEqual(
      gateOf(call({ subagent_type: "rebase" }), state({ offered: new Set() })),
      { _tag: "Deny", reason: SUBAGENT_TEXTS.gone("rebase") },
    )
    assert.deepStrictEqual(
      gateOf(call({ subagent_type: "rebase" }), state({ passes: new Set(["rebase"]) })),
      { _tag: "Pass", key: "rebase" },
    )
    assert.deepStrictEqual(gateOf(call({ subagent_type: "rebase" }), state()), {
      _tag: "Ask",
      key: "rebase",
    })
  })

  const Input = Arbitrary.schema(
    Schema.Record(
      Schema.Literals([
        "isolation",
        "model",
        "effort",
        "mode",
        "name",
        "description",
        "subagent_type",
        "run_in_background",
        "prompt",
      ]),
      Schema.Union([Schema.String, Schema.Boolean]),
    ),
  )

  it.prop(
    "a rendered call never keeps what would give it more, and runs in the foreground while its run lives",
    { input: Input, foreground: Arbitrary.schema(Schema.Boolean) },
    ({ input, foreground }) => {
      const rendered = callInputOf(
        "rebase",
        { folder: "/repo", branch: "main" },
        "Rebase onto main.",
        "Keep my fix.",
        input,
        foreground,
      )
      for (const field of STRIPPED_CALL_FIELDS) assert.notProperty(rendered, field)
      assert.strictEqual(
        rendered.prompt,
        SUBAGENT_TEXTS.task("rebase", "/repo", "main", "Rebase onto main.", "Keep my fix."),
      )
      if (foreground) assert.strictEqual(rendered.run_in_background, false)
      else assert.strictEqual(rendered.run_in_background, input.run_in_background)
      assert.strictEqual(rendered.description, input.description)
      assert.strictEqual(rendered.subagent_type, input.subagent_type)
    },
  )

  it("the task starts with where it works and its instructions", () => {
    assert.strictEqual(
      SUBAGENT_TEXTS.task("rebase", "/repo", null, "Do it.", "Now."),
      '<daive-agent key="rebase">\nYou work in /repo.\n\nDo it.\n</daive-agent>\n\nWhat the session asks:\nNow.',
    )
  })
})

describe("shadowedOf and offeredDigest", () => {
  const offered = [
    { key: "rebase", look: { description: `Rebases.${SUBAGENT_TEXTS.mark}` } },
    { key: "review", look: { description: `Reviews.${SUBAGENT_TEXTS.mark}`, maxTurns: 5 } },
    { key: "fix", look: { description: `Fixes.${SUBAGENT_TEXTS.mark}` } },
  ]

  it("shadows a key Claude Code does not list, or lists without Daive's mark", () => {
    const shadowed = shadowedOf(offered, [
      { name: "rebase", description: `Rebases.${SUBAGENT_TEXTS.mark}` },
      { name: "review", description: "My own reviewer." },
    ])
    assert.deepStrictEqual([...shadowed].toSorted(), ["fix", "review"])
  })

  it("changes with what is offered and shadowed, never with the order", () => {
    const none = new Set<string>()
    assert.strictEqual(offeredDigest(offered, none), offeredDigest([...offered].reverse(), none))
    assert.notStrictEqual(offeredDigest(offered, none), offeredDigest(offered.slice(1), none))
    assert.notStrictEqual(offeredDigest(offered, none), offeredDigest(offered, new Set(["fix"])))
    const [first, ...rest] = offered
    if (first === undefined) return
    assert.notStrictEqual(
      offeredDigest(offered, none),
      offeredDigest([{ ...first, look: { ...first.look, maxTurns: 9 } }, ...rest], none),
    )
  })
})
