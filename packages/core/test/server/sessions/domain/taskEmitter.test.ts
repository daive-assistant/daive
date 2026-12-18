import { SessionHoldup, SessionTask } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  HOLDUP_AFTER_MS,
  nextSend,
  PROGRESS_EVERY_MS,
  type Sent,
  type Shown,
} from "../../../../src/server/sessions/domain/taskEmitter.ts"

const task = (patch: Partial<SessionTask> = {}) =>
  new SessionTask({
    id: "t-1",
    parent: null,
    toolUse: "call-1",
    kind: "agent",
    label: "Review the error handling",
    detail: "general-purpose",
    background: true,
    state: "working",
    cause: null,
    startedAt: 0,
    endedAt: null,
    usage: null,
    lastTool: null,
    summary: null,
    retry: null,
    ...patch,
  })

const holdup = (since: number) =>
  new SessionHoldup({
    toolUse: "call-9",
    tool: "Bash",
    label: "pnpm test",
    task: null,
    since,
    canBackground: true,
  })

const shown = (tasks: ReadonlyArray<SessionTask>, held: SessionHoldup | null = null): Shown => ({
  tasks,
  holdup: held,
})

/** What the emitter sends at `now`, from `sent`. */
const at = (sent: Sent | null, now: number, what: Shown) => nextSend(sent, what, now)

describe("taskEmitter", () => {
  it("starts with a reset of all there is", () => {
    const first = at(null, 0, shown([task()]))
    assert.isTrue(first.change?.reset)
    assert.deepStrictEqual(
      first.change?.put.map((one) => one.id),
      ["t-1"],
    )
    assert.isNull(first.wakeAt)
  })

  it("holds a progress back, and never sends a state older than the book's", () => {
    const first = at(null, 0, shown([task()]))
    // A progress 100 ms later waits for its turn.
    const progress = at(
      first.sent,
      100,
      shown([task({ usage: { tokens: 10, tools: 1, durationMs: 100 } })]),
    )
    assert.isNull(progress.change)
    assert.strictEqual(progress.wakeAt, PROGRESS_EVERY_MS)
    // The task ends before the wake: its end leaves at once, with the counters it reached.
    const ended = task({
      usage: { tokens: 20, tools: 2, durationMs: 150 },
      state: "done",
      endedAt: 150,
    })
    const end = at(progress.sent, 150, shown([ended]))
    assert.strictEqual(end.change?.put[0]?.state, "done")
    assert.strictEqual(end.change?.put[0]?.usage?.tokens, 20)
    // The wake that was due finds nothing to send: the end is never undone.
    const wake = at(end.sent, PROGRESS_EVERY_MS, shown([ended]))
    assert.isNull(wake.change)
    assert.strictEqual([...wake.sent.tasks.values()][0]?.state, "done")
  })

  it("sends a progress once its time came", () => {
    const first = at(null, 0, shown([task()]))
    const progress = at(first.sent, 300, shown([task({ lastTool: "Read" })]))
    assert.strictEqual(progress.change?.put[0]?.lastTool, "Read")
    assert.isFalse(progress.change?.reset)
  })

  it("keeps the object of a task that did not change", () => {
    const first = at(null, 0, shown([task(), task({ id: "t-2" })]))
    const next = at(
      first.sent,
      10,
      shown([task(), task({ id: "t-2", state: "done", endedAt: 10 })]),
    )
    assert.deepStrictEqual(
      next.change?.put.map((one) => one.id),
      ["t-2"],
    )
    assert.strictEqual(next.sent.tasks.get("t-1"), first.sent.tasks.get("t-1"))
  })

  it("tells what left at once", () => {
    const first = at(null, 0, shown([task()]))
    const next = at(first.sent, 10, shown([]))
    assert.deepStrictEqual(next.change?.gone, ["t-1"])
  })

  it("gives no holdup for a call of 1 s, and one for a call that lasts", () => {
    const first = at(null, 0, shown([]))
    const short = at(first.sent, 1_000, shown([], holdup(0)))
    assert.isNull(short.change)
    assert.strictEqual(short.wakeAt, HOLDUP_AFTER_MS)
    // The call ended at 1 s: nothing was ever told.
    const ended = at(short.sent, 1_100, shown([]))
    assert.isNull(ended.change)
    assert.isNull(ended.wakeAt)
    // A call that lasts is told once it waited 2 s, then its end at once.
    const long = at(ended.sent, 2_000, shown([], holdup(0)))
    assert.strictEqual(long.change?.holdup?.label, "pnpm test")
    const over = at(long.sent, 2_050, shown([]))
    assert.isNotNull(over.change)
    assert.isNull(over.change?.holdup)
  })
})
