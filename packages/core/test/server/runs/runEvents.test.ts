import {
  CORE_EVENT_KINDS,
  dataBytes,
  EVENT_LIMITS,
  type EventData,
  literal,
  type Run,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { dataIssue } from "../../../src/server/events/domain/events.ts"
import { fitData } from "../../../src/server/runs/domain/eventData.ts"
import {
  chainOf,
  rootOf,
  runEventsOf,
  runScopeOf,
} from "../../../src/server/runs/domain/runEvents.ts"
import { storedRun } from "./runsKit.ts"

/** A run of `status` on one merge request. */
const runOf = (status: Run["status"], patch: Partial<Run> = {}): Run =>
  storedRun(0, "run-1", status, 0, {
    subject: { kind: "acme", name: "fix-ci" },
    targets: { mr: [{ kind: "forge.merge_request", id: "1:42", label: "team/api!42" }] },
    ...patch,
  })

/** Every event recorded follows the core's kind of its name. */
const assertDeclared = (events: ReadonlyArray<{ name: string; data: EventData }>) => {
  for (const event of events) {
    const kind = CORE_EVENT_KINDS.find((one) => one.name === event.name)
    assert.isDefined(kind, event.name)
    if (kind !== undefined) assert.isNull(dataIssue(kind, event.data), event.name)
  }
}

const names = (events: ReadonlyArray<{ name: string }>) => events.map((one) => one.name)

describe("data too long for an event", () => {
  it("is kept as it is when it fits", () => {
    const data = { run: "run-1", text: "short" }
    assert.strictEqual(fitData(data), data)
  })

  it("is cut, its largest values first, within the limit, and says so", () => {
    const fitted = fitData(
      { run: "run-1", text: "é".repeat(10_000), input: { command: "x".repeat(5_000) } },
      2_000,
    )
    assert.isAtMost(dataBytes(fitted), 2_000)
    assert.strictEqual(fitted.run, "run-1")
    assert.strictEqual(fitted.truncated, true)
    assert.isTrue(typeof fitted.text === "string" && fitted.text.endsWith("…"))
    // A record stays a record, its fields cut: never its JSON as a text.
    assert.isTrue(typeof fitted.input === "object" && !Array.isArray(fitted.input))
  })

  it("keeps a list a list, dropping its last items, each kept whole", () => {
    const targets = Array.from({ length: 150 }, (_, i) => ({
      kind: "forge.merge_request",
      id: `1:${i}`,
      label: `team/api!${i}`,
    }))
    const fitted = fitData({ run: "run-1", targets }, 2_000)
    assert.isAtMost(dataBytes(fitted), 2_000)
    const kept = fitted.targets as ReadonlyArray<unknown>
    assert.isTrue(Array.isArray(kept))
    assert.isAbove(kept.length, 0)
    assert.isBelow(kept.length, targets.length)
    assert.deepStrictEqual(kept, targets.slice(0, kept.length))
    assert.strictEqual(fitted.run, "run-1")
  })

  it("lets a run on many targets with long outputs still say what happened to it", () => {
    const targets = Array.from({ length: 400 }, (_, i) => ({
      kind: "forge.merge_request",
      id: `1:${i}`,
      label: `team/api!${i} ${"x".repeat(40)}`,
    }))
    const run = runOf("succeeded", {
      targets: { mr: targets },
      outputs: { report: "é".repeat(20_000), items: Array.from({ length: 500 }, (_, i) => i) },
    })
    const happened = runEventsOf(runOf("running"), run)
    assert.deepStrictEqual(names(happened), ["core.run.succeeded"])
    // With room left for what the events' own scrubbing may add.
    for (const one of happened) assert.isBelow(dataBytes(one.data), EVENT_LIMITS.dataBytes)
    // Its kind reads it: the targets a list of targets, at most as many as a list holds.
    assertDeclared(happened)
    const data = happened[0]?.data
    assert.isTrue(Array.isArray(data?.targets))
    assert.strictEqual(data?.truncated, true)
    assert.strictEqual(data?.status, "succeeded")
  })
})

describe("what a run records", () => {
  it("is queued when put, and a step says it was launched to its parent", () => {
    const put = runEventsOf(undefined, runOf("queued"))
    assert.deepStrictEqual(names(put), ["core.run.queued"])
    assert.deepStrictEqual([put[0]?.data.action, put[0]?.data.actionKind], ["fix-ci", "acme"])
    const step = runEventsOf(undefined, runOf("queued", { id: "run-2", parent: "run-1" }))
    assert.deepStrictEqual(names(step), ["core.run.childLaunched", "core.run.queued"])
    assert.strictEqual(step[0]?.about, "run-1")
    assert.strictEqual(step[0]?.data.run, "run-2")
    assert.strictEqual(step[0]?.data.parent, "run-1")
    assertDeclared([...put, ...step])
  })

  it("starts once out of the queue, and resumes out of a wait or an interruption", () => {
    assert.deepStrictEqual(names(runEventsOf(runOf("queued"), runOf("preparing"))), [
      "core.run.started",
    ])
    assert.deepStrictEqual(names(runEventsOf(runOf("preparing"), runOf("running"))), [])
    assert.deepStrictEqual(names(runEventsOf(runOf("waiting"), runOf("running"))), [
      "core.run.resumed",
    ])
    assert.deepStrictEqual(names(runEventsOf(runOf("interrupted"), runOf("running"))), [
      "core.run.resumed",
    ])
  })

  it("waits, and says when it starts waiting for me", () => {
    const forMe = runEventsOf(runOf("running"), runOf("waiting", { waitingForMe: true }))
    assert.deepStrictEqual(names(forMe), ["core.run.waiting", "core.run.waitingForMe"])
    assert.deepStrictEqual(
      names(runEventsOf(runOf("waiting"), runOf("waiting", { waitingForMe: true }))),
      ["core.run.waitingForMe"],
    )
    assert.deepStrictEqual(
      names(
        runEventsOf(
          runOf("waiting", { waitingForMe: true }),
          runOf("waiting", { waitingForMe: true }),
        ),
      ),
      [],
    )
    assertDeclared(forMe)
  })

  it("ends with its outputs, and a step returns to its parent", () => {
    const outputs = { summary: "Green again", count: 3 }
    const ended = runEventsOf(
      runOf("running", { id: "run-2", parent: "run-1" }),
      runOf("succeeded", { id: "run-2", parent: "run-1", outputs }),
    )
    assert.deepStrictEqual(names(ended), ["core.run.succeeded", "core.run.returned"])
    assert.deepStrictEqual(ended[0]?.data.outputs, outputs)
    assert.isUndefined(ended[0]?.data.outputForm)
    assert.strictEqual(ended[0]?.about, "run-2")
    assert.strictEqual(ended[1]?.about, "run-1")
    assert.deepStrictEqual(ended[0]?.data.targets, [
      { kind: "forge.merge_request", id: "1:42", label: "team/api!42" },
    ])
    assertDeclared(ended)
  })

  it("says how its action drew its outputs, as one scalar", () => {
    const outputs = { text: "## Sizes" }
    const outputForm = {
      form: { form: "text" as const },
      specs: [
        {
          name: "text",
          type: "markdown" as const,
          label: literal("Text"),
          description: "The report.",
        },
      ],
      version: null,
    }
    const ended = runEventsOf(
      runOf("running", { id: "run-2", parent: "run-1" }),
      runOf("succeeded", { id: "run-2", parent: "run-1", outputs, outputForm }),
    )
    assert.deepStrictEqual(
      ended.map((one) => one.data.outputForm),
      ["text", "text"],
    )
    assertDeclared(ended)
  })

  it("says why it failed, and tells my pause and my abandon apart", () => {
    const failed = runEventsOf(
      runOf("running"),
      runOf("failed", { error: literal("exit 2"), outputs: {} }),
    )
    assert.deepStrictEqual(names(failed), ["core.run.failed"])
    assert.strictEqual(failed[0]?.data.reason, "exit 2")
    assert.isUndefined(failed[0]?.data.outputs)
    assert.strictEqual(
      runEventsOf(runOf("running"), runOf("failed", { limit: "cost" }))[0]?.data.reason,
      "limit.cost",
    )
    assert.deepStrictEqual(
      names(runEventsOf(runOf("running"), runOf("interrupted", { paused: true }))),
      ["core.run.paused"],
    )
    assert.deepStrictEqual(names(runEventsOf(runOf("running"), runOf("interrupted"))), [
      "core.run.interrupted",
    ])
    assert.deepStrictEqual(
      names(runEventsOf(runOf("running"), runOf("running", { abandoning: true }))),
      ["core.run.abandoned"],
    )
    assertDeclared(failed)
  })

  it("records nothing when its status stays", () => {
    assert.deepStrictEqual(runEventsOf(runOf("running"), runOf("running", { updatedAt: 9 })), [])
  })
})

describe("the scope of what happens in a run", () => {
  const rule = { _tag: "Rule", rule: "core/r-1", event: "ev-1", approved: true, depth: 2 } as const
  const top = runOf("running", { id: "top", launchedBy: rule })
  const step = runOf("running", {
    id: "step",
    parent: "top",
    launchedBy: { _tag: "Run", run: "top", step: "a#1" },
  })
  const all = new Map([
    [top.id, top],
    [step.id, step],
  ])

  it("names the run, the top of its tree and the chain a rule started", () => {
    assert.strictEqual(rootOf(all, step), "top")
    assert.deepStrictEqual(runScopeOf(all, step), {
      run: "step",
      root: "top",
      cause: "ev-1",
      depth: 2,
    })
    assert.deepStrictEqual(runScopeOf(all, top), {
      run: "top",
      root: "top",
      cause: "ev-1",
      depth: 2,
    })
  })

  it("is part of no chain when no rule launched its tree", () => {
    assert.deepStrictEqual(chainOf({ _tag: "Me" }), {})
    assert.deepStrictEqual(chainOf(undefined), {})
    const mine = runOf("running")
    assert.deepStrictEqual(runScopeOf(new Map([[mine.id, mine]]), mine), {
      run: "run-1",
      root: "run-1",
    })
  })
})
