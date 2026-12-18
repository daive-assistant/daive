import { readFileSync } from "node:fs"
import { SESSION_TASK_LIMITS, ToolResult, ToolUse } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { eventsOf } from "../../../../src/server/sessions/adapters/sdkTranslation.ts"
import {
  closeTasks,
  emptyBook,
  foldTasks,
  holdupOf,
  LOST_AFTER_MS,
  runningInBackground,
  settleTasks,
  shownTasks,
  type TaskBook,
  type TaskReport,
  type TaskSignal,
} from "../../../../src/server/sessions/domain/taskBook.ts"
import type { RunningTask, TaskStarted } from "../../../../src/server/sessions/domain/taskEvents.ts"

/*
 * The book of a session's tasks: the seven invariants of spec 04, one `describe` each, then the
 * property that the order of a trace's messages does not change where it ends.
 */

const started = (task: string, fields: Partial<TaskStarted> = {}): TaskStarted => ({
  _tag: "TaskStarted",
  task,
  run: "r1",
  toolUse: null,
  parent: null,
  type: "local_agent",
  agentType: "general-purpose",
  label: `Task ${task}`,
  workflow: null,
  background: true,
  hidden: false,
  ...fields,
})

const report = (
  task: string,
  status = "completed",
  fields: Partial<Extract<TaskSignal, { _tag: "TaskReported" }>> = {},
): TaskSignal => ({
  _tag: "TaskReported",
  task,
  run: "r1",
  toolUse: null,
  status,
  restart: false,
  summary: `${task} ${status}`,
  outputFile: null,
  usage: null,
  durationMs: 1_000,
  hidden: false,
  ...fields,
})

const changed = (task: string, status: string | null, run: string | null = "r1"): TaskSignal => ({
  _tag: "TaskChanged",
  task,
  run,
  status,
  label: null,
  endedAt: null,
  error: null,
  background: null,
})

const progress = (task: string, run: string | null = "r1", tokens = 10): TaskSignal => ({
  _tag: "TaskProgressed",
  task,
  run,
  label: null,
  usage: { tokens, tools: 1, durationMs: 100 },
  lastTool: "Read",
  summary: null,
})

const entry = (task: string, run: string | null = "r1", parent: string | null = null) =>
  ({
    task,
    run,
    type: "local_agent",
    label: `Task ${task}`,
    agentType: null,
    parent,
  }) satisfies RunningTask

const listed = (...tasks: ReadonlyArray<RunningTask>): TaskSignal => ({
  _tag: "TasksRunning",
  tasks,
})

/** Folds `signals` from `book`, at `now`, with the lines they wrote. */
const fold = (signals: ReadonlyArray<TaskSignal>, now = 0, book: TaskBook = emptyBook) =>
  signals.reduce(
    (at, signal) => {
      const folded = foldTasks(at.book, signal, now)
      return { book: folded.book, reports: [...at.reports, ...folded.reports] }
    },
    { book, reports: [] as ReadonlyArray<TaskReport> },
  )

const taskOf = (book: TaskBook, id: string) => shownTasks(book).find((task) => task.id === id)

describe("1. no order is assumed", () => {
  it("keeps a firm end final for its run", () => {
    const { book } = fold([
      started("a"),
      report("a"),
      changed("a", "running"),
      listed(entry("a")),
      started("a"),
      progress("a"),
    ])
    assert.strictEqual(taskOf(book, "a")?.state, "done")
    assert.strictEqual(runningInBackground(book), 0)
  })

  it("opens the task again on a run strictly greater, from a start, a change or the list", () => {
    for (const again of [
      started("a", { run: "r2" }),
      changed("a", "running", "r2"),
      listed(entry("a", "r2")),
    ]) {
      const { book } = fold([started("a"), report("a"), again])
      assert.strictEqual(taskOf(book, "a")?.state, "working", again._tag)
    }
  })

  it("lets only a start open a task again when Claude Code gives no run", () => {
    const base = [started("a", { run: null }), report("a", "completed", { run: null })]
    assert.strictEqual(
      taskOf(fold([...base, changed("a", "running", null)]).book, "a")?.state,
      "done",
    )
    assert.strictEqual(taskOf(fold([...base, listed(entry("a", null))]).book, "a")?.state, "done")
    assert.strictEqual(
      taskOf(fold([...base, started("a", { run: null })]).book, "a")?.state,
      "working",
    )
  })

  it("drops what a smaller run says", () => {
    const { book } = fold([
      started("a", { run: "r2" }),
      progress("a", "r1"),
      report("a", "completed", { run: "r1" }),
      changed("a", "failed", "r1"),
    ])
    const task = taskOf(book, "a")
    assert.strictEqual(task?.state, "working")
    assert.isNull(task?.usage)
  })

  it("keeps a progress told before the start without making a task of it", () => {
    const before = fold([progress("a", "r1", 42)])
    assert.deepStrictEqual(shownTasks(before.book), [])
    const { book } = fold([started("a")], 0, before.book)
    assert.strictEqual(taskOf(book, "a")?.usage?.tokens, 42)
  })
})

describe("2. the ends have a strength", () => {
  it("never lets a weaker end take the place of a stronger one", () => {
    const { book } = fold([
      started("a", { toolUse: "u1" }),
      report("a", "completed"),
      changed("a", "failed"),
      { _tag: "CallAnswered", toolUse: "u1", settled: "ended" },
    ])
    const task = taskOf(book, "a")
    assert.strictEqual(task?.state, "done")
    assert.strictEqual(task?.summary, "a completed")
  })

  it("lets a stronger end of the same run take the place of a weaker one", () => {
    const settled = fold([
      started("a", { toolUse: "u1", background: false }),
      { _tag: "CallAnswered", toolUse: "u1", settled: "ended" },
    ])
    assert.strictEqual(taskOf(settled.book, "a")?.state, "done")
    const updated = fold([changed("a", "failed")], 0, settled.book)
    assert.strictEqual(taskOf(updated.book, "a")?.state, "failed")
    const reported = fold([report("a", "stopped")], 0, updated.book)
    assert.strictEqual(taskOf(reported.book, "a")?.state, "stopped")
  })
})

describe("3. a soft end is undone by a sign of life", () => {
  it("holds a background task out of the list for 2 s for lost, until it shows again", () => {
    const out = fold([started("a"), listed(entry("a")), listed()], 0)
    const due = foldTasks(out.book, listed(), 0)
    assert.strictEqual(due.settleAt, LOST_AFTER_MS)
    assert.strictEqual(
      taskOf(settleTasks(out.book, LOST_AFTER_MS - 1, false).book, "a")?.state,
      "working",
    )
    const lost = settleTasks(out.book, LOST_AFTER_MS, false).book
    const task = taskOf(lost, "a")
    assert.strictEqual(task?.state, "stopped")
    assert.strictEqual(task?.cause, "lost")
    for (const life of [listed(entry("a")), progress("a"), changed("a", "running")]) {
      const back = taskOf(fold([life], 3_000, lost).book, "a")
      assert.strictEqual(back?.state, "working", life._tag)
      assert.isNull(back?.cause ?? null)
    }
  })

  it("holds a foreground task still alive when the turn ends for lost", () => {
    const { book } = fold([started("a", { background: false })])
    assert.strictEqual(taskOf(settleTasks(book, 0, false).book, "a")?.state, "working")
    const over = settleTasks(book, 0, true).book
    assert.strictEqual(taskOf(over, "a")?.cause, "lost")
    assert.strictEqual(taskOf(fold([progress("a")], 1, over).book, "a")?.state, "working")
  })

  it("never holds for lost a task Claude Code never listed nothing for", () => {
    const { book } = fold([started("a")])
    assert.isNull(foldTasks(book, progress("a"), 0).settleAt)
    assert.strictEqual(taskOf(settleTasks(book, 60_000, false).book, "a")?.state, "working")
  })
})

describe("4. a parent is resolved when shown", () => {
  it("shows a parent Daive never saw as none, and the parent once it is known", () => {
    const child = fold([started("b", { parent: "a" })])
    assert.isNull(taskOf(child.book, "b")?.parent)
    assert.strictEqual(taskOf(fold([started("a")], 0, child.book).book, "b")?.parent, "a")
  })

  it("cuts a cycle at its oldest task", () => {
    const { book } = fold([started("a", { parent: "b" })], 0)
    const both = fold([started("b", { parent: "a" })], 5, book).book
    assert.isNull(taskOf(both, "a")?.parent)
    assert.strictEqual(taskOf(both, "b")?.parent, "a")
  })

  it("ends what dies with its owner when the owner ends, and leaves the rest", () => {
    const { book } = fold([
      started("a"),
      { _tag: "ToolUse", id: "c1", tool: "Bash", input: { command: "sleep 60" } } as TaskSignal,
      started("b", { parent: "a", toolUse: "c1", type: "local_bash", background: true }),
      started("c", { parent: "a", type: "local_bash", background: true }),
      {
        _tag: "TaskAnswered",
        agentId: "a",
        parentToolUse: "u",
        toolUse: "c1",
        isError: false,
        settled: "background",
        endsWithOwner: true,
      },
      report("a"),
    ])
    assert.strictEqual(taskOf(book, "b")?.state, "stopped")
    assert.strictEqual(taskOf(book, "b")?.cause, "parent")
    assert.strictEqual(taskOf(book, "c")?.state, "working")
  })
})

describe("5. one line per report", () => {
  it("writes one for a background task with no parent, once per run", () => {
    const { reports } = fold([started("a"), report("a"), report("a"), changed("a", "completed")])
    assert.deepStrictEqual(
      reports.map((line) => [line.task, line.state, line.summary]),
      [["a", "done", "a completed"]],
    )
    const again = fold([started("a", { run: "r2" }), report("a", "failed", { run: "r2" })])
    assert.strictEqual(again.reports.length, 1)
  })

  it("writes none for a child, a foreground task, a hidden one or a soft end", () => {
    const { reports } = fold([
      started("a"),
      started("b", { parent: "a" }),
      report("b"),
      started("f", { background: false }),
      report("f"),
      started("h", { hidden: true }),
      report("h"),
    ])
    assert.deepStrictEqual(reports, [])
    const lost = settleTasks(fold([started("x"), listed()]).book, LOST_AFTER_MS, false)
    assert.deepStrictEqual(lost.reports, [])
    assert.strictEqual(taskOf(lost.book, "x")?.cause, "lost")
  })

  it("writes the line of a report that comes after a soft end, then", () => {
    const lost = settleTasks(fold([started("x"), listed()]).book, LOST_AFTER_MS, false).book
    const late = fold([report("x", "completed")], 3_000, lost)
    assert.strictEqual(late.reports.length, 1)
    assert.strictEqual(taskOf(late.book, "x")?.state, "done")
    assert.isNull(taskOf(late.book, "x")?.cause ?? null)
  })

  it("writes one for a task Daive never saw start, with the cause of a restart", () => {
    const { book, reports } = fold([report("z", "stopped", { restart: true })])
    assert.deepStrictEqual(
      reports.map((line) => [line.task, line.state, line.cause]),
      [["z", "stopped", "restart"]],
    )
    assert.strictEqual(taskOf(book, "z")?.cause, "restart")
  })
})

describe("6. a stop I asked is noted before it is sent", () => {
  it("makes the end that follows mine, whatever Claude Code says", () => {
    for (const end of [report("a", "completed"), changed("a", "killed"), report("a", "failed")]) {
      const { book, reports } = fold([started("a"), { _tag: "StopAsked", task: "a" }, end])
      const task = taskOf(book, "a")
      assert.strictEqual(task?.state, "stopped", end._tag)
      assert.strictEqual(task?.cause, "me", end._tag)
      if (end._tag === "TaskReported") assert.strictEqual(reports[0]?.cause, "me")
    }
    const closed = closeTasks(
      fold([started("a"), { _tag: "StopAsked", task: "a" }]).book,
      "closed",
      0,
    )
    assert.strictEqual(taskOf(closed.book, "a")?.cause, "me")
  })

  it("changes nothing of a task that already ended", () => {
    const { book } = fold([started("a"), report("a"), { _tag: "StopAsked", task: "a" }])
    assert.strictEqual(taskOf(book, "a")?.state, "done")
    assert.isNull(taskOf(book, "a")?.cause ?? null)
  })
})

describe("7. the book keeps a bounded past", () => {
  it("keeps 200 ended tasks and 2,000 closed calls, the oldest leaving first, the living always", () => {
    const signals: Array<TaskSignal> = [started("alive")]
    for (let n = 0; n < 250; n += 1) signals.push(started(`t${n}`), report(`t${n}`))
    let at = fold([]).book
    signals.forEach((signal, index) => {
      at = foldTasks(at, signal, index).book
    })
    const ids = shownTasks(at).map((task) => task.id)
    assert.strictEqual(ids.length, SESSION_TASK_LIMITS.ended + 1)
    assert.include(ids, "alive")
    assert.notInclude(ids, "t0")
    assert.include(ids, "t249")

    let calls = foldTasks(emptyBook, new ToolUse({ id: "open", tool: "Bash", input: {} }), 0).book
    for (let n = 0; n < 2_100; n += 1) {
      calls = foldTasks(calls, new ToolUse({ id: `c${n}`, tool: "Read", input: {} }), n).book
      calls = foldTasks(calls, new ToolResult({ id: `c${n}`, isError: false, text: "" }), n).book
    }
    assert.strictEqual(calls.calls.size, SESSION_TASK_LIMITS.calls + 1)
    assert.isTrue(calls.calls.has("open"))
    assert.isFalse(calls.calls.has("c0"))
  })
})

describe("holdupOf", () => {
  const bash = new ToolUse({ id: "u1", tool: "Bash", input: { command: "pnpm test" } })

  it("is the open call of the conversation, with its command", () => {
    const holdup = holdupOf(fold([bash], 7).book)
    assert.deepStrictEqual(
      [holdup?.toolUse, holdup?.tool, holdup?.label, holdup?.task, holdup?.since],
      ["u1", "Bash", "pnpm test", null, 7],
    )
    assert.isTrue(holdup?.canBackground)
    const answered = fold([new ToolResult({ id: "u1", isError: false, text: "ok" })], 8)
    assert.isNull(holdupOf(fold([bash], 7, answered.book).book))
  })

  it("goes down through a foreground agent to what it waits on, or its own call", () => {
    const agent = new ToolUse({ id: "u2", tool: "Agent", input: { description: "Review" } })
    const base = fold([agent, started("a", { toolUse: "u2", background: false })], 1).book
    const own = holdupOf(base)
    assert.deepStrictEqual([own?.toolUse, own?.label, own?.task], ["u2", "Review", null])
    const inside = fold(
      [
        {
          _tag: "TaskCalled",
          agentId: "a",
          parentToolUse: "u2",
          toolUse: "c1",
          tool: "mcp__daive__hello_greet",
          command: null,
        },
      ],
      2,
      base,
    ).book
    const deep = holdupOf(inside)
    assert.deepStrictEqual(
      [deep?.toolUse, deep?.tool, deep?.task, deep?.canBackground],
      ["c1", "mcp__daive__hello_greet", "a", false],
    )
  })
})

describe("runningInBackground", () => {
  it("counts the last list, but what it names that already ended", () => {
    const { book } = fold([listed(entry("a"), entry("b")), report("a")])
    assert.strictEqual(runningInBackground(book), 1)
    assert.strictEqual(runningInBackground(closeTasks(book, "closed", 0).book), 0)
  })

  it("survives the critic's case: a report, a list that still names it, an empty list", () => {
    const { book } = fold([started("a"), listed(entry("a")), report("a"), listed(entry("a"))])
    assert.strictEqual(taskOf(book, "a")?.state, "done")
    assert.strictEqual(runningInBackground(book), 0)
    const empty = fold([listed()], 0, book).book
    assert.strictEqual(taskOf(empty, "a")?.state, "done")
    assert.strictEqual(runningInBackground(empty), 0)
  })
})

/** The messages of a fixture, as the adapter translates them, what the book folds. */
const traceOf = (name: string): ReadonlyArray<TaskSignal> => {
  const messages: ReadonlyArray<object> = JSON.parse(
    readFileSync(new URL(`../fixtures/tasks/${name}`, import.meta.url), "utf8"),
  )
  return messages.flatMap((message) =>
    eventsOf(message as Parameters<typeof eventsOf>[0]).flatMap((event): Array<TaskSignal> => {
      switch (event._tag) {
        case "TaskStarted":
        case "TaskProgressed":
        case "TaskChanged":
        case "TaskReported":
        case "TasksRunning":
        case "TaskCalled":
        case "TaskAnswered":
        case "CallAnswered":
        case "TaskRetrying":
        case "ToolUse":
        case "ToolResult":
          return [event]
        default:
          return []
      }
    }),
  )
}

/** What a book ends as: each task's state, how it ended, its kind and track, and the count. */
const endOf = (book: TaskBook) => ({
  tasks: shownTasks(book).map((task) => ({
    id: task.id,
    state: task.state,
    cause: task.cause,
    kind: task.kind,
    background: task.background,
    parent: task.parent,
    label: task.label,
    detail: task.detail,
  })),
  background: runningInBackground(book),
})

/** A random generator from a seed: the same shuffles on every run. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

const shuffled = <A>(items: ReadonlyArray<A>, random: () => number): Array<A> => {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const swap = copy[i] as A
    copy[i] = copy[j] as A
    copy[j] = swap
  }
  return copy
}

describe("the order of a trace", () => {
  for (const name of ["background-agent.shape.json", "command-sent-to-background.shape.json"]) {
    it(`ends the same however the messages of ${name} are mixed, lists included`, () => {
      const trace = traceOf(name)
      const expected = endOf(fold(trace).book)
      const random = seeded(name.length)
      for (let round = 0; round < 300; round += 1) {
        const order = shuffled(trace, random)
        assert.deepStrictEqual(endOf(fold(order).book), expected, `round ${round}`)
      }
    })
  }

  it("reads the agent of the trace as it ended, its command with it", () => {
    const { book, reports } = fold(traceOf("background-agent.shape.json"))
    const agent = taskOf(book, "a1")
    assert.deepStrictEqual(
      [agent?.kind, agent?.state, agent?.background, agent?.detail, agent?.summary],
      ["agent", "done", true, "general-purpose", "Three errors are swallowed in src/queue.ts."],
    )
    const command = taskOf(book, "b1")
    assert.deepStrictEqual(
      [command?.kind, command?.state, command?.cause, command?.parent, command?.detail],
      ["shell", "stopped", "parent", "a1", 'rg "catch \\(" src'],
    )
    assert.deepStrictEqual(
      reports.map((line) => line.task),
      ["a1"],
    )
    assert.strictEqual(runningInBackground(book), 0)
    assert.isNull(holdupOf(book))
  })

  it("reads a command sent to the background as one, ended by its report", () => {
    const { book, reports } = fold(traceOf("command-sent-to-background.shape.json"))
    const command = taskOf(book, "s1")
    assert.deepStrictEqual(
      [command?.kind, command?.state, command?.background, command?.detail],
      ["shell", "done", true, "pnpm test"],
    )
    assert.deepStrictEqual(
      reports.map((line) => [line.task, line.durationMs]),
      [["s1", 182_000]],
    )
  })
})
