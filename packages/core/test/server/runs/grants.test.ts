import { type Grant, ME_GRANT, NARROWEST, ROOT } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  type Ancestor,
  ancestorsOf,
  grantOf,
  openingMode,
  refusedBelow,
  startedAlone,
} from "../../../src/server/runs/domain/grants.ts"

/** What a root launched by none of my gestures gets, besides who is behind it and its mode. */
const alone = (behind: "rule" | "nobody", maxMode: Grant["maxMode"]): Grant => ({
  ...ROOT,
  behind,
  maxMode,
  gesture: false,
})

describe("what each way of launching receives", () => {
  it("me, the launch dialog or Run again: me behind it, any mode, my gesture", () => {
    assert.deepStrictEqual(grantOf({ _tag: "Me" }), {
      behind: "me",
      maxMode: "auto",
      depth: 16,
      starts: 1000,
      budgetUsd: null,
      shadow: false,
      gesture: true,
    })
  })

  it("my rule started alone: the rule behind it, my mode of that moment", () => {
    assert.deepStrictEqual(
      grantOf({ _tag: "Alone", behind: "rule", mine: "default" }),
      alone("rule", "default"),
    )
  })

  it("a plugin's rule I let start alone: the same, the rule behind it, my mode", () => {
    assert.deepStrictEqual(
      grantOf({ _tag: "Alone", behind: "rule", mine: "acceptEdits" }),
      alone("rule", "acceptEdits"),
    )
  })

  it("any rule after my go-ahead: mine, my gesture", () => {
    assert.deepStrictEqual(grantOf({ _tag: "Me" }), ME_GRANT)
  })

  it("a plugin alone: nobody behind it, my mode", () => {
    assert.deepStrictEqual(
      grantOf({ _tag: "Alone", behind: "nobody", mine: "default" }),
      alone("nobody", "default"),
    )
  })

  it("a step: its parent's, one launch less deep, with no gesture", () => {
    assert.deepStrictEqual(grantOf({ _tag: "Step", parent: ME_GRANT }), {
      ...ME_GRANT,
      depth: 15,
      gesture: false,
    })
    const narrowed = { ...alone("rule", "plan"), depth: 3, starts: 7, shadow: true }
    assert.deepStrictEqual(grantOf({ _tag: "Step", parent: narrowed }), {
      ...narrowed,
      depth: 2,
    })
    // Past the last launch in a row, it stays at 0.
    assert.strictEqual(grantOf({ _tag: "Step", parent: { ...ME_GRANT, depth: 0 } }).depth, 0)
  })

  it("Claude from a session, after my card: no more than the session, in its mode", () => {
    assert.deepStrictEqual(grantOf({ _tag: "Claude", session: ME_GRANT, mode: "plan" }), {
      ...ME_GRANT,
      maxMode: "plan",
      depth: 15,
      gesture: false,
    })
    // A session that may do less keeps it so: its mode never widens it.
    assert.deepStrictEqual(
      grantOf({ _tag: "Claude", session: alone("rule", "default"), mode: "auto" }),
      { ...alone("rule", "default"), depth: 15 },
    )
    assert.strictEqual(
      grantOf({ _tag: "Claude", session: NARROWEST, mode: "auto" }).behind,
      "nobody",
    )
  })

  it("me, from the dialog opened in a session: mine", () => {
    assert.deepStrictEqual(grantOf({ _tag: "Me" }), ME_GRANT)
  })
})

describe("what each session receives", () => {
  it("one I open: mine", () => {
    assert.deepStrictEqual(grantOf({ _tag: "Me" }), ME_GRANT)
  })

  it("a plugin's outside any run: a rule behind it, the wider of my mode and acceptEdits", () => {
    assert.deepStrictEqual(
      grantOf({ _tag: "PluginSession", mine: "default" }),
      alone("rule", "acceptEdits"),
    )
    assert.deepStrictEqual(grantOf({ _tag: "PluginSession", mine: "auto" }), alone("rule", "auto"))
    assert.deepStrictEqual(
      grantOf({ _tag: "PluginSession", mine: "plan" }),
      alone("rule", "acceptEdits"),
    )
  })
})

describe("the mode a session opens in", () => {
  it("behind me: what it asks, within the grant; nothing asked, nothing set", () => {
    assert.strictEqual(openingMode(ME_GRANT, "auto", "default"), "auto")
    assert.strictEqual(openingMode(ME_GRANT, "plan", "default"), "plan")
    assert.isUndefined(openingMode(ME_GRANT, undefined, "default"))
    const planned = { ...ME_GRANT, maxMode: "plan" as const }
    assert.strictEqual(openingMode(planned, "auto", "default"), "plan")
    // My default would do more than the grant allows: it is narrowed, never left to itself.
    assert.strictEqual(openingMode(planned, undefined, "default"), "plan")
  })

  it("not behind me: what it asks, within the grant and my mode of now", () => {
    const rule = alone("rule", "acceptEdits")
    assert.strictEqual(openingMode(rule, "auto", "acceptEdits"), "acceptEdits")
    assert.strictEqual(openingMode(rule, "auto", "default"), "default")
    assert.strictEqual(openingMode(rule, "plan", "auto"), "plan")
    assert.strictEqual(openingMode(rule, undefined, "default"), "default")
    assert.strictEqual(openingMode(alone("nobody", "auto"), "auto", "auto"), "auto")
    assert.strictEqual(openingMode(NARROWEST, "auto", "auto"), "plan")
  })
})

describe("how far a tree may launch", () => {
  const at = (grant: Grant, started = 0): Ancestor => ({ grant, started })

  it("refuses the 17th launch in a row, and lets the 16th go", () => {
    // The chain of grants of a tree launched by me, the deepest first.
    const chain: Array<Grant> = [ME_GRANT]
    for (let i = 0; i < 16; i++) {
      chain.unshift(grantOf({ _tag: "Step", parent: chain[0] ?? ME_GRANT }))
    }
    // 17 runs: the root and 16 steps; the deepest may launch no more.
    assert.isNull(refusedBelow(chain.slice(1).map((grant) => at(grant))))
    assert.strictEqual(refusedBelow(chain.map((grant) => at(grant))), "depth")
  })

  it("refuses the 1,001st run of a tree, counted on any of its ancestors", () => {
    assert.isNull(refusedBelow([at(ME_GRANT, 999)]))
    assert.strictEqual(refusedBelow([at(ME_GRANT, 1000)]), "starts")
    const step = grantOf({ _tag: "Step", parent: ME_GRANT })
    assert.strictEqual(refusedBelow([at(step, 3), at(ME_GRANT, 1000)]), "starts")
    assert.isNull(refusedBelow([at(step, 3), at(ME_GRANT, 4)]))
  })

  it("counts a session that launches as an ancestor of what it launches", () => {
    const session = grantOf({ _tag: "Claude", session: ME_GRANT, mode: "default" })
    assert.strictEqual(refusedBelow([at({ ...session, depth: 0 })]), "depth")
    assert.strictEqual(refusedBelow([at(session, 1000)]), "starts")
    assert.isNull(refusedBelow([at(session, 12)]))
  })

  it("lets a root go: nothing above it", () => {
    assert.isNull(refusedBelow([]))
  })

  it("reads its ancestors from the runs kept, nearest first, with what each started", () => {
    const step = grantOf({ _tag: "Step", parent: ME_GRANT })
    const runs = new Map(
      [
        { id: "top", parent: null, grant: ME_GRANT },
        { id: "mid", parent: "top", grant: step },
        { id: "leaf", parent: "mid", grant: { ...step, depth: 14 } },
        { id: "other", parent: "top", grant: step },
        { id: "lost", parent: "gone", grant: step },
      ].map((run) => [run.id, run] as const),
    )
    assert.deepStrictEqual(ancestorsOf(runs, "mid"), [
      { grant: step, started: 1 },
      { grant: ME_GRANT, started: 3 },
    ])
    // A parent no longer kept ends the chain.
    assert.deepStrictEqual(ancestorsOf(runs, "lost"), [{ grant: step, started: 0 }])
    assert.deepStrictEqual(ancestorsOf(runs, "nowhere"), [])
  })
})

describe("a run started alone", () => {
  it("is a root nobody started by hand: a rule's alone or a plugin's", () => {
    assert.isTrue(startedAlone({ parent: null, grant: alone("rule", "default") }))
    assert.isTrue(startedAlone({ parent: null, grant: alone("nobody", "default") }))
    assert.isFalse(startedAlone({ parent: null, grant: ME_GRANT }))
    // A step counts with its root, never alone.
    assert.isFalse(startedAlone({ parent: "top", grant: alone("rule", "default") }))
  })
})
