import {
  type LaunchedBy,
  type RunStatus,
  type RunSummary,
  runReportMessageOf,
  SessionTask,
  type SessionTaskKind,
  type SessionTaskState,
  TaskEnded,
  ToolUse,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import type { Item } from "./conversationModel.ts"
import {
  emptyLaneBook,
  gutterOf,
  hereOf,
  type LaneBook,
  nextThread,
  piecesOf,
  runLinesOf,
  runOfThread,
  runThreadId,
  startsThread,
  type Thread,
  type ThreadRun,
  type Tick,
  threadRunsOf,
  threadsAt,
  threadsOf,
  tickAt,
  ticksOf,
} from "./threads.ts"

const task = (
  id: string,
  more: Partial<{
    parent: string | null
    toolUse: string | null
    kind: SessionTaskKind
    state: SessionTaskState
    background: boolean
  }> = {},
) =>
  new SessionTask({
    id,
    parent: more.parent ?? null,
    toolUse: more.toolUse === undefined ? `call-${id}` : more.toolUse,
    kind: more.kind ?? "agent",
    label: `Task ${id}`,
    detail: null,
    state: more.state ?? "working",
    background: more.background ?? true,
    cause: null,
    startedAt: 0,
    endedAt: null,
    usage: null,
    lastTool: null,
    summary: null,
    retry: null,
  })

const said = (seq: number): Item => ({ kind: "assistant", seq, text: `Line ${seq}` })

const call = (seq: number, id: string): Item => ({
  kind: "tool",
  seq,
  use: new ToolUse({ id, tool: "Agent", input: {} }),
  result: null,
  request: null,
})

const ended = (seq: number, id: string, toolUse = `call-${id}`): Item => ({
  kind: "taskEnd",
  seq,
  event: new TaskEnded({
    task: id,
    run: null,
    toolUse,
    kind: "agent",
    label: `Task ${id}`,
    state: "done",
    cause: null,
    summary: null,
    durationMs: 1_000,
  }),
})

const progressed = (id: string, tools: number | null, lastTool: string | null = null) =>
  new SessionTask({
    ...task(id),
    usage: tools === null ? null : { tokens: 0, tools, durationMs: 0 },
    lastTool,
  })

const called = (seq: number, tool: string): Item => ({
  kind: "tool",
  seq,
  use: new ToolUse({ id: `use-${seq}`, tool, input: {} }),
  result: null,
  request: null,
})

const laneOf = (threads: ReadonlyArray<Thread>, id: string) =>
  threads.find((thread) => thread.id === id)?.lane

describe("threadsOf", () => {
  it("draws a task of the background from its call, and none of the foreground", () => {
    const items = [said(1), call(2, "call-a"), call(3, "call-b"), said(4)]
    const { threads } = threadsOf(
      items,
      [task("a"), task("b", { background: false })],
      4,
      emptyLaneBook,
    )
    assert.deepStrictEqual(threads, [
      { id: "a", kind: "agent", lane: 1, from: 2, to: null, back: false },
    ])
  })

  it("leaves out a task with a parent, and one whose call is not in the conversation", () => {
    const calls = new Set(["call-a"])
    assert.isFalse(startsThread(task("a", { parent: "p" }), calls, emptyLaneBook))
    assert.isFalse(startsThread(task("b"), calls, emptyLaneBook))
    assert.isTrue(startsThread(task("a"), calls, emptyLaneBook))
  })

  it("keeps the thread of a task once in the background that came back to the foreground", () => {
    const items = [call(1, "call-a"), said(2)]
    const first = threadsOf(items, [task("a")], 2, emptyLaneBook)
    const back = threadsOf(items, [task("a", { background: false })], 2, first.book)
    assert.strictEqual(laneOf(back.threads, "a"), 1)
  })

  it("gives the two first lanes, then a bundle in the third", () => {
    const items = [call(1, "call-a"), call(2, "call-b"), call(3, "call-c"), call(4, "call-d")]
    const { threads } = threadsOf(
      items,
      [task("a"), task("b"), task("c"), task("d")],
      4,
      emptyLaneBook,
    )
    assert.deepStrictEqual(
      threads.map((thread) => [thread.id, thread.lane]),
      [
        ["a", 1],
        ["b", 2],
        ["c", 3],
        ["d", 3],
      ],
    )
    assert.strictEqual(gutterOf(threads, [], 5, 5), "1=a~ 2=b~ 3=*2~")
  })

  it("ends a thread at its end line, back to Claude, and gives its lane again after it", () => {
    const items = [call(1, "call-a"), said(2), ended(3, "a"), call(4, "call-b")]
    const { threads } = threadsOf(items, [task("b")], 4, emptyLaneBook)
    assert.deepStrictEqual(
      threads.map((thread) => [thread.id, thread.lane, thread.to, thread.back]),
      [
        ["a", 1, 3, true],
        ["b", 1, null, false],
      ],
    )
  })

  it("stops a thread where its end was seen, then takes it to the line that comes after", () => {
    const items = [call(1, "call-a"), said(2)]
    const seen = threadsOf(items, [task("a", { state: "done" })], 2, emptyLaneBook)
    assert.deepStrictEqual(seen.threads[0], {
      id: "a",
      kind: "agent",
      lane: 1,
      from: 1,
      to: 2,
      back: false,
    })
    assert.strictEqual(seen.book.endSeen.get("a"), 2)
    const line = threadsOf([...items, ended(3, "a")], [task("a", { state: "done" })], 3, seen.book)
    assert.strictEqual(line.threads[0]?.to, 3)
    assert.isTrue(line.threads[0]?.back)
    assert.strictEqual(line.book, seen.book, "the book did not grow")
  })

  it("keeps the end seen when another thread took the lane before the line came", () => {
    const items = [call(1, "call-a"), said(2)]
    const seen = threadsOf(items, [task("a", { state: "done" })], 2, emptyLaneBook)
    const next = [...items, call(3, "call-b")]
    const taken = threadsOf(next, [task("a", { state: "done" }), task("b")], 3, seen.book)
    assert.strictEqual(laneOf(taken.threads, "b"), 1)
    const late = threadsOf([...next, ended(4, "a")], [task("b")], 4, taken.book)
    assert.deepStrictEqual(
      late.threads.map((thread) => [thread.id, thread.lane, thread.to]),
      [
        ["a", 1, 2],
        ["b", 1, null],
      ],
    )
  })

  it("draws no thread of a task Daive no longer knows, unless its end line is there", () => {
    const items = [call(1, "call-a"), call(2, "call-b"), ended(3, "b")]
    const before = threadsOf(items, [task("a"), task("b")], 3, emptyLaneBook)
    const after = threadsOf(items, [], 3, before.book)
    assert.deepStrictEqual(
      after.threads.map((thread) => thread.id),
      ["b"],
    )
    assert.strictEqual(after.book, before.book)
  })
})

describe("gutterOf", () => {
  const threads: ReadonlyArray<Thread> = [
    { id: "a", kind: "agent", lane: 1, from: 2, to: 6, back: true },
    { id: "b", kind: "shell", lane: 2, from: 3, to: null, back: false },
    { id: "c", kind: "agent", lane: 3, from: 4, to: 5, back: false },
  ]

  it("tells each lane's piece beside a row", () => {
    assert.strictEqual(gutterOf(threads, [], 1, 1), "")
    assert.strictEqual(gutterOf(threads, [], 2, 2), "1<a")
    assert.strictEqual(gutterOf(threads, [], 3, 3), "1=a 2<b~")
    assert.strictEqual(gutterOf(threads, [], 5, 5), "1=a 2=b~ 3|c")
    assert.strictEqual(gutterOf(threads, [], 6, 6), "1>a 2=b~")
    assert.strictEqual(gutterOf(threads, [], 7, null), "2=b~", "the row being written")
    assert.strictEqual(gutterOf(threads, [], 2, 6), "1<>a 2<b~ 3<|c", "a group of rows")
  })

  it("counts the ticks of a row, three at most", () => {
    const ticks = [1, 2, 3, 4].map((tools) => ({ task: "b", row: 4, tools, tool: "Read" }))
    assert.strictEqual(gutterOf(threads, ticks, 4, 4), "1=a 2=b~.3 3<c")
    assert.strictEqual(gutterOf(threads, ticks.slice(0, 2), 4, 4), "1=a 2=b~.2 3<c")
  })

  it("reads back what it wrote, ids of every kind", () => {
    const odd: ReadonlyArray<Thread> = [
      { id: "a.b ~*1", kind: "agent", lane: 1, from: 1, to: null, back: false },
      { id: "x", kind: "agent", lane: 3, from: 1, to: null, back: false },
      { id: "y", kind: "agent", lane: 3, from: 2, to: 3, back: true },
    ]
    const code = gutterOf(odd, [{ task: "a.b ~*1", row: 2, tools: 1, tool: null }], 2, 2)
    assert.deepStrictEqual(piecesOf(code), [
      {
        lane: 1,
        starts: false,
        back: false,
        stops: false,
        id: "a.b ~*1",
        count: 1,
        live: true,
        ticks: 1,
      },
      {
        lane: 3,
        starts: true,
        back: false,
        stops: false,
        id: null,
        count: 2,
        live: true,
        ticks: 0,
      },
    ])
  })
})

describe("t and Shift+T", () => {
  const threads: ReadonlyArray<Thread> = [
    { id: "c", kind: "agent", lane: 3, from: 1, to: null, back: false },
    { id: "a", kind: "agent", lane: 1, from: 2, to: null, back: false },
    { id: "b", kind: "agent", lane: 2, from: 3, to: 4, back: true },
  ]

  it("goes through the threads that pass at the height read, by lane", () => {
    const here = threadsAt(threads, 3, 3)
    assert.deepStrictEqual(
      here.map((thread) => thread.id),
      ["a", "b", "c"],
    )
    assert.strictEqual(nextThread(here, null, 1)?.id, "a")
    assert.strictEqual(nextThread(here, null, -1)?.id, "c")
    assert.strictEqual(nextThread(here, "a", 1)?.id, "b")
    assert.strictEqual(nextThread(here, "c", 1)?.id, "a")
    assert.strictEqual(nextThread(here, "a", -1)?.id, "c")
    assert.isNull(nextThread([], "a", 1))
    assert.deepStrictEqual(
      threadsAt(threads, 5, null).map((thread) => thread.id),
      ["a", "c"],
    )
  })
})

/** A small generator of numbers, the same for the same seed. */
const random = (seed: number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

/**
 * A conversation that grows at random, with its tasks: calls that start a task in the background
 * or the foreground, tasks sent to the background, tasks that end with their line at once, later,
 * or before them, tasks that leave as after a restart, the same tasks sent again (`reset`); calls
 * that launch a run, runs that end, and the list of runs that cannot be read for a while.
 */
const run = (
  seed: number,
  steps: number,
  check: (state: {
    readonly items: ReadonlyArray<Item>
    readonly tasks: ReadonlyArray<SessionTask>
    readonly before: LaneBook
    readonly after: LaneBook
    readonly threads: ReadonlyArray<Thread>
  }) => void,
) => {
  const next = random(seed)
  const pick = <A>(list: ReadonlyArray<A>): A | undefined => list[Math.floor(next() * list.length)]
  const items: Array<Item> = []
  let tasks: Array<SessionTask> = []
  /** End lines to come, after their task ended. */
  let lines: Array<string> = []
  let runs: Array<ThreadRun> = []
  let runsRead = true
  /** Tasks whose line came while they still go on. */
  let book = emptyLaneBook
  let count = 0
  for (let step = 0; step < steps; step++) {
    const seq = items.length + 1
    const roll = next()
    const live = tasks.filter((one) => one.state === "working")
    if (roll < 0.3) items.push(said(seq))
    else if (roll < 0.36) {
      const id = `r${count++}`
      items.push(call(seq, `call-${id}`))
      runs.push(aRun(id))
    } else if (roll < 0.5) {
      const id = `t${count++}`
      items.push(call(seq, `call-${id}`))
      if (next() < 0.8) tasks.push(task(id, { background: next() < 0.7 }))
    } else if (roll < 0.58) {
      const one = pick(live.filter((candidate) => !candidate.background))
      if (one !== undefined) {
        tasks = tasks.map((other) =>
          other === one ? new SessionTask({ ...other, background: true }) : other,
        )
      }
    } else if (roll < 0.8) {
      const one = pick(live)
      const over = pick(runs.filter((candidate) => candidate.live))
      if (over !== undefined && next() < 0.4) {
        runs = runs.map((other) => (other === over ? { ...other, live: false } : other))
      } else if (one !== undefined) {
        const how = next()
        if (how < 0.4) items.push(ended(seq, one.id))
        else if (one.background) lines.push(one.id)
        // A line may come while its task is still told alive.
        if (how >= 0.4 || next() < 0.7) {
          tasks = tasks.map((other) =>
            other === one ? new SessionTask({ ...other, state: "done" }) : other,
          )
        }
      }
    } else if (roll < 0.9) {
      const id = pick(lines)
      if (id !== undefined) {
        items.push(ended(seq, id))
        lines = lines.filter((one) => one !== id)
      }
    } else if (roll < 0.94) {
      // A restart: the tasks before are gone for good, and so are their lines to come.
      tasks = []
      lines = []
    } else {
      // A reset: the same tasks, sent again; the runs, unreadable then read again.
      tasks = tasks.map((one) => new SessionTask({ ...one }))
      runsRead = !runsRead
    }
    const before = book
    const result = threadsOf(items, tasks, items.at(-1)?.seq ?? 0, book, runsRead ? runs : [])
    book = result.book
    check({ items, tasks, before, after: book, threads: result.threads })
  }
}

const SEEDS = Array.from({ length: 200 }, (_, index) => index + 1)

describe("the threads, on conversations drawn at random", () => {
  it("never change a lane given, nor an end seen", () => {
    for (const seed of SEEDS) {
      run(seed, 80, ({ before, after }) => {
        for (const [id, lane] of before.lanes) {
          assert.strictEqual(after.lanes.get(id), lane, `seed ${seed}: the lane of ${id}`)
        }
        for (const [id, seq] of before.endSeen) {
          assert.strictEqual(after.endSeen.get(id), seq, `seed ${seed}: the end seen of ${id}`)
        }
      })
    }
  })

  it("never put two threads at once in lane 1 or 2", () => {
    for (const seed of SEEDS) {
      run(seed, 80, ({ threads }) => {
        for (const lane of [1, 2]) {
          const held = threads.filter((thread) => thread.lane === lane)
          for (const [index, a] of held.entries()) {
            for (const b of held.slice(index + 1)) {
              const meet =
                a.from <= (b.to ?? Number.POSITIVE_INFINITY) &&
                b.from <= (a.to ?? Number.POSITIVE_INFINITY)
              assert.isFalse(meet, `seed ${seed}: ${a.id} and ${b.id} in lane ${lane}`)
            }
          }
        }
      })
    }
  })

  it("draws each thread whole: one start, at most one end, every row between", () => {
    for (const seed of SEEDS) {
      run(seed, 80, ({ items, threads }) => {
        // Each item a row, then the row being written.
        const rows: ReadonlyArray<readonly [number, number | null]> = [
          ...items.map((item) => [item.seq, item.seq] as const),
          [(items.at(-1)?.seq ?? 0) + 0.5, null],
        ]
        const codes = rows.map(([first, last]) => piecesOf(gutterOf(threads, [], first, last)))
        for (const thread of threads) {
          const carried = rows.flatMap(([first, last], index) =>
            threadsAt(threads, first, last).some((one) => one.id === thread.id) ? [index] : [],
          )
          assert.isAbove(carried.length, 0, `seed ${seed}: ${thread.id} is drawn`)
          const [start = 0] = carried
          const end = carried.at(-1) ?? 0
          assert.strictEqual(carried.length, end - start + 1, `seed ${seed}: ${thread.id} is whole`)
          if (thread.lane === 3) continue
          const pieces = carried.map(
            (index) => codes[index]?.filter((piece) => piece.id === thread.id) ?? [],
          )
          for (const here of pieces) assert.strictEqual(here.length, 1, `seed ${seed}: once a row`)
          const flat = pieces.flat()
          assert.strictEqual(flat.filter((piece) => piece.starts).length, 1)
          assert.isTrue(flat[0]?.starts, `seed ${seed}: ${thread.id} starts at its call`)
          assert.isAtMost(flat.filter((piece) => piece.back || piece.stops).length, 1)
        }
        // A bundle counts the threads of lane 3 that pass.
        for (const [index, [first, last]] of rows.entries()) {
          const third = threadsAt(threads, first, last).filter((thread) => thread.lane === 3)
          const piece = codes[index]?.find((one) => one.lane === 3)
          assert.strictEqual(piece?.count ?? 0, third.length, `seed ${seed}: the bundle`)
        }
      })
    }
  })
})

describe("ticksOf", () => {
  it("gives a tick per call a task made since, the tool named on the last alone", () => {
    const ticks = ticksOf(new Map([["a", 2]]), [progressed("a", 4, "Grep")], 9)
    assert.deepStrictEqual(ticks, [
      { task: "a", row: 9, tools: 3, tool: null },
      { task: "a", row: 9, tools: 4, tool: "Grep" },
    ])
  })

  it("gives none for what the tab did not see: an unknown task, no progress, no growth", () => {
    const before = new Map([
      ["b", 3],
      ["c", 5],
    ])
    const tasks = [progressed("a", 7, "Read"), progressed("b", null), progressed("c", 5, "Read")]
    assert.deepStrictEqual(ticksOf(before, tasks, 4), [])
    assert.deepStrictEqual(ticksOf(new Map([["b", 3]]), [progressed("b", 2)], 4), [], "never down")
  })

  it("keeps the last three of a long jump", () => {
    const ticks = ticksOf(new Map([["a", 0]]), [progressed("a", 40, "Read")], 1)
    assert.deepStrictEqual(
      ticks.map((tick) => tick.tools),
      [38, 39, 40],
    )
  })
})

describe("tickAt", () => {
  const ticks: ReadonlyArray<Tick> = [
    { task: "a", row: 3, tools: 1, tool: "Grep" },
    { task: "b", row: 3, tools: 1, tool: "Read" },
    { task: "a", row: 5, tools: 2, tool: "Read" },
    { task: "a", row: 5, tools: 3, tool: "Bash" },
    { task: "a", row: 8, tools: 4, tool: "Edit" },
  ]

  it("takes the last call seen at the row or before", () => {
    assert.strictEqual(tickAt(ticks, "a", 5)?.tools, 3)
    assert.strictEqual(tickAt(ticks, "a", 4)?.tools, 1)
    assert.strictEqual(tickAt(ticks, "a", 7.5)?.tools, 3)
    assert.strictEqual(tickAt(ticks, "b", 9)?.tool, "Read")
  })

  it("takes the last of all beside the row being written, none before the first", () => {
    assert.strictEqual(tickAt(ticks, "a", null)?.tools, 4)
    assert.isNull(tickAt(ticks, "a", 2))
    assert.isNull(tickAt(ticks, "c", null))
  })
})

describe("hereOf", () => {
  const thread: ReadonlyArray<Item> = [
    { kind: "user", seq: 1, text: "Find them" },
    called(2, "Grep"),
    said(3),
    called(4, "Read"),
    called(5, "Bash"),
  ]
  const tick = (tools: number, tool: string | null): Tick => ({ task: "a", row: 1, tools, tool })

  it("goes after the call that was its count, when its tool is the one named", () => {
    assert.strictEqual(hereOf(thread, 0, tick(1, "Grep")), 1)
    assert.strictEqual(hereOf(thread, 0, tick(2, "Read")), 3)
    assert.strictEqual(hereOf(thread, 0, tick(3, "Bash")), 4)
  })

  it("says nothing when the tool is not the one named, or none was", () => {
    assert.isNull(hereOf(thread, 0, tick(2, "Edit")))
    assert.isNull(hereOf(thread, 0, tick(2, null)))
  })

  it("says nothing when an earlier entry is cut, or the count is too big", () => {
    assert.isNull(hereOf(thread, 3, tick(1, "Grep")))
    assert.isNull(hereOf(thread, 0, tick(4, "Bash")))
    assert.isNull(hereOf(thread, 0, tick(0, "Grep")))
    assert.isNull(hereOf([], 0, tick(1, "Grep")))
  })
})

/** The part of a run that its thread reads. */
const launched = (
  id: string,
  more: Partial<{ by: LaunchedBy; parent: string | null; status: RunStatus }> = {},
) =>
  ({
    id,
    launchedBy: more.by ?? { _tag: "Session", session: "s1", toolUse: `call-${id}`, by: "claude" },
    parent: more.parent ?? null,
    status: more.status ?? "running",
  }) as unknown as RunSummary

const aRun = (id: string, live = true): ThreadRun => ({
  id: runThreadId(id),
  toolUse: `call-${id}`,
  live,
})

describe("the thread of a run launched from the session", () => {
  it("names its thread `run:<id>`, which the side of the run takes", () => {
    assert.strictEqual(runThreadId("r1"), "run:r1")
    assert.strictEqual(runOfThread("run:r1"), "r1")
    assert.isNull(runOfThread("a1"))
    assert.isNull(runOfThread("run:"))
  })

  it("keeps the runs Claude launched from this session by a call, with no parent", () => {
    const runs = [
      launched("r1"),
      launched("r2", { status: "succeeded" }),
      launched("r3", { by: { _tag: "Session", session: "s1", toolUse: null, by: "me" } }),
      launched("r4", { by: { _tag: "Session", session: "other", toolUse: "x", by: "claude" } }),
      launched("r5", { by: { _tag: "Me" } }),
      launched("r6", { parent: "r1" }),
      launched("r7", { status: "interrupted" }),
    ]
    assert.deepStrictEqual(threadRunsOf(runs, "s1"), [
      { id: "run:r1", toolUse: "call-r1", live: true },
      { id: "run:r2", toolUse: "call-r2", live: false },
      { id: "run:r7", toolUse: "call-r7", live: true },
    ])
  })

  it("finds the end line of each run in the first report that names it", () => {
    const report = (seq: number, ...ids: ReadonlyArray<string>): Item => ({
      kind: "user",
      seq,
      text: "",
      letters: [
        {
          from: "runs",
          text: runReportMessageOf(
            ids.map((id) => ({
              id,
              action: "script:summarize",
              label: `Run ${id}`,
              status: "succeeded",
              data: {},
              outside: false,
            })),
          ),
        },
      ],
    })
    const items = [call(1, "call-r1"), said(2), report(3, "r1", "r2"), report(4, "r1")]
    const lines = runLinesOf(items)
    assert.deepStrictEqual(
      [...lines],
      [
        ["r1", 3],
        ["r2", 3],
      ],
    )
    assert.deepStrictEqual(threadRunsOf([launched("r1", { status: "succeeded" })], "s1", lines), [
      { id: "run:r1", toolUse: "call-r1", live: false, line: 3 },
    ])
    const { threads } = threadsOf(
      items,
      [],
      4,
      emptyLaneBook,
      threadRunsOf([launched("r1", { status: "succeeded" })], "s1", lines),
    )
    assert.deepStrictEqual(
      threads.map((thread) => [thread.from, thread.to, thread.back]),
      [[1, 3, true]],
      "an ended run whose report is there goes from its call back to Claude on it",
    )
  })

  it("runs from its call, in the lane it was given, beside the threads of tasks", () => {
    const items = [said(1), call(2, "call-r1"), call(3, "call-a"), said(4)]
    const { threads, book } = threadsOf(items, [task("a")], 4, emptyLaneBook, [aRun("r1")])
    assert.deepStrictEqual(
      threads.map((thread) => [thread.id, thread.kind, thread.lane, thread.from, thread.to]),
      [
        ["run:r1", "run", 1, 2, null],
        ["a", "agent", 2, 3, null],
      ],
    )
    assert.strictEqual(gutterOf(threads, [], 4, 4), "1=run%3Ar1~ 2=a~")
    assert.strictEqual(gutterOf(threads, [], 2, 2), "1<run%3Ar1~")
    assert.strictEqual(book.lanes.get("run:r1"), 1)
  })

  it("draws none of a run whose call is not in the conversation", () => {
    const { threads } = threadsOf([said(1)], [], 1, emptyLaneBook, [aRun("r1")])
    assert.deepStrictEqual(threads, [])
  })

  it("ends where Daive saw it end, and keeps its lane when its list is lost then read again", () => {
    const items = [call(1, "call-r1"), said(2)]
    const live = threadsOf(items, [], 2, emptyLaneBook, [aRun("r1")])
    const over = threadsOf([...items, said(3)], [], 3, live.book, [aRun("r1", false)])
    assert.deepStrictEqual(
      over.threads.map((thread) => [thread.lane, thread.to, thread.back]),
      [[1, 3, false]],
    )
    const later = threadsOf([...items, said(3), said(4)], [], 4, over.book, [aRun("r1", false)])
    assert.strictEqual(later.threads[0]?.to, 3, "the end seen is kept")
    const lost = threadsOf([...items, said(3), said(4)], [], 4, over.book, [])
    assert.deepStrictEqual(lost.threads, [])
    const back = threadsOf([...items, said(3), said(4)], [], 4, lost.book, [aRun("r1", false)])
    assert.strictEqual(back.threads[0]?.lane, 1)
    assert.strictEqual(back.book, lost.book, "the book did not grow")
  })

  it("stops at its call a run first seen already ended, and leaves its lane to the next", () => {
    const items = [call(1, "call-r1"), said(2), call(3, "call-a"), said(4)]
    const { threads, book } = threadsOf(items, [task("a")], 4, emptyLaneBook, [aRun("r1", false)])
    assert.deepStrictEqual(
      threads.map((thread) => [thread.id, thread.lane, thread.from, thread.to, thread.back]),
      [
        ["run:r1", 1, 1, 1, false],
        ["a", 1, 3, null, false],
      ],
    )
    assert.strictEqual(book.endSeen.get("run:r1"), 1)
  })

  it("goes back to Claude on its end line, come after its end was seen", () => {
    const items = [call(1, "call-r1"), said(2)]
    const live = threadsOf(items, [], 2, emptyLaneBook, [aRun("r1")])
    const over = threadsOf([...items, said(3)], [], 3, live.book, [aRun("r1", false)])
    assert.deepStrictEqual(
      over.threads.map((thread) => [thread.to, thread.back]),
      [[3, false]],
    )
    const line = threadsOf([...items, said(3), said(4), said(5)], [], 5, over.book, [
      { ...aRun("r1", false), line: 5 },
    ])
    assert.deepStrictEqual(
      line.threads.map((thread) => [thread.lane, thread.to, thread.back]),
      [[1, 5, true]],
    )
    assert.strictEqual(gutterOf(line.threads, [], 5, 5), "1>run%3Ar1")
  })

  it("draws in the third the run that came back to a lane another took meanwhile", () => {
    const items = [call(1, "call-r1"), said(2)]
    const first = threadsOf(items, [], 2, emptyLaneBook, [aRun("r1")])
    const more = [...items, call(3, "call-a")]
    const away = threadsOf(more, [task("a")], 3, first.book, [])
    assert.strictEqual(laneOf(away.threads, "a"), 1)
    const back = threadsOf(more, [task("a")], 3, away.book, [aRun("r1")])
    assert.strictEqual(laneOf(back.threads, "a"), 1, "the one that took it keeps it")
    assert.strictEqual(laneOf(back.threads, "run:r1"), 3)
    assert.strictEqual(back.book.lanes.get("run:r1"), 1, "the book still says what it said")
  })

  it("never gives a lane twice, a run among the tasks", () => {
    const items = [call(1, "call-r1"), call(2, "call-a"), call(3, "call-b")]
    const first = threadsOf(items, [task("a")], 3, emptyLaneBook, [aRun("r1")])
    const second = threadsOf(items, [task("a"), task("b")], 3, first.book, [aRun("r1")])
    assert.deepStrictEqual(
      second.threads.map((thread) => [thread.id, thread.lane]),
      [
        ["run:r1", 1],
        ["a", 2],
        ["b", 3],
      ],
    )
  })
})
