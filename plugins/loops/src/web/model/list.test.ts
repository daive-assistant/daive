import { literal, type RunSummary } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { emptyLoop, type LoopView, type Round } from "../../shared/loop.ts"
import { parseUntil } from "../../shared/until.ts"
import {
  asksMe,
  groupOf,
  LIST_CODEC,
  progressOf,
  rowsOf,
  searchRows,
  startsAgainHere,
  usualWorkspace,
} from "./list.ts"

const run = (over: Partial<RunSummary>): RunSummary =>
  ({
    id: "r1",
    subject: { kind: "loop", name: "new" },
    label: literal("Loop"),
    targets: { workspace: [{ kind: "workspace", id: "shop", label: "shop" }] },
    placement: { workspace: "shop", checkout: { _tag: "Main" }, path: "/shop" },
    parent: null,
    waits: [],
    waitingForMe: false,
    status: "running",
    ...over,
  }) as RunSummary

const ASK: RunSummary["waits"] = [
  { _tag: "Kind", id: "ask", reason: literal("Stuck"), forMe: true, since: 0, until: null },
]

describe("groupOf", () => {
  it("puts what waits for me first, then what goes on, then what is over", () => {
    assert.strictEqual(groupOf(run({ status: "waiting", waitingForMe: true })), "waiting")
    assert.strictEqual(groupOf(run({ status: "waiting" })), "working")
    assert.strictEqual(groupOf(run({ status: "interrupted" })), "working")
    assert.strictEqual(groupOf(run({ status: "succeeded" })), "finished")
    // A failure not dismissed yet still asks for me.
    assert.strictEqual(groupOf(run({ status: "failed", waitingForMe: true })), "waiting")
  })

  it("counts a loop a workflow runs, whose wait its parent carries", () => {
    assert.isTrue(asksMe(run({ parent: "w1", waits: ASK })))
    assert.isFalse(asksMe(run({ waits: ASK })))
  })
})

describe("searchRows", () => {
  it("looks in the goal, the check, the name and the folder", () => {
    const rows = rowsOf(
      [run({}), run({ id: "r2", subject: { kind: "loop", name: "lint" }, label: literal("Lint") })],
      [{ run: "r1", goal: "Make the tests pass.", check: "sh check.sh", until: null }],
    )
    const found = (search: string) => searchRows(rows, search).map(({ run }) => run.id)
    assert.deepStrictEqual(found(""), ["r1", "r2"])
    assert.deepStrictEqual(found("CHECK tests"), ["r1"])
    assert.deepStrictEqual(found("lint shop"), ["r2"])
    // An unnamed loop is not found by the label they all have.
    assert.deepStrictEqual(found("loop"), [])
  })
})

describe("startsAgainHere", () => {
  it("only for a loop over, on a workspace", () => {
    assert.isTrue(startsAgainHere(run({ status: "succeeded" })))
    assert.isFalse(startsAgainHere(run({})))
    const targets = { target: [{ kind: "gitlab.merge_request", id: "team/api!42", label: "!42" }] }
    assert.isFalse(startsAgainHere(run({ status: "succeeded", targets })))
  })
})

describe("usualWorkspace", () => {
  it("is the only one, else my last loop's while it is there", () => {
    assert.strictEqual(usualWorkspace(["api"], []), "api")
    assert.isNull(usualWorkspace(["api", "shop"], []))
    assert.strictEqual(usualWorkspace(["api", "shop"], [run({})]), "shop")
    assert.isNull(usualWorkspace(["api", "web"], [run({})]))
  })
})

describe("progressOf", () => {
  const measured = (n: number, value: number | null) =>
    ({ _tag: "Round", n, measure: { value } }) as Round
  const loop = (...values: ReadonlyArray<number | null>): LoopView => ({
    ...emptyLoop("r1", 0),
    beats: values.map((value, n) => measured(n, value)),
  })
  const until = parseUntil("# failed = 0")

  it("says where the number started and where it is", () => {
    assert.deepStrictEqual(progressOf(loop(14, 11, null), until), {
      from: "14",
      to: "11 failed",
      goal: "0",
    })
    assert.deepStrictEqual(progressOf(loop(14), until), { from: null, to: "14 failed", goal: "0" })
  })

  it("says nothing without a number", () => {
    assert.isNull(progressOf(loop(null), until))
    assert.isNull(progressOf(loop(14), null))
  })
})

describe("the list's address", () => {
  it("leaves the defaults out", () => {
    assert.strictEqual(LIST_CODEC.encode({ show: "all", search: "" }), "")
    const query = { show: "waiting", search: "tests" } as const
    assert.deepStrictEqual(LIST_CODEC.decode(new URLSearchParams(LIST_CODEC.encode(query))), query)
  })
})
