import {
  PermissionRequest,
  type Session,
  SessionHoldup,
  SessionTask,
  type SessionTaskKind,
  type SessionTaskState,
  type Text,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { SessionsWebMessages } from "../messages.ts"
import { itemsOf } from "./conversationModel.ts"
import { type Now, type NowInput, nowOf, nowRowsOf, nowTitleOf, shownRowsOf } from "./nowModel.ts"
import { entries, request, session } from "./testing.ts"

const task = (
  id: string,
  more: Partial<{
    parent: string | null
    toolUse: string | null
    kind: SessionTaskKind
    state: SessionTaskState
    background: boolean
    startedAt: number
    label: string
  }> = {},
) =>
  new SessionTask({
    id,
    parent: more.parent ?? null,
    toolUse: more.toolUse === undefined ? id : more.toolUse,
    kind: more.kind ?? "shell",
    label: more.label ?? `Task ${id}`,
    detail: null,
    state: more.state ?? "working",
    background: more.background ?? true,
    cause: null,
    startedAt: more.startedAt ?? 0,
    endedAt: null,
    usage: null,
    lastTool: null,
    summary: null,
    retry: null,
  })

const holdup = new SessionHoldup({
  toolUse: "t1",
  tool: "Bash",
  label: "pnpm test",
  task: null,
  since: 10,
  canBackground: true,
})

const running = session("s", "Sign the webhooks", "running")

/** `base` with more of its fields, as the server would send it. */
const sessionWith = (base: Session, more: Partial<Session>): Session =>
  ({ ...base, ...more }) as Session

const input = (more: Partial<NowInput> = {}): NowInput => ({
  session: running,
  items: [],
  tasks: [],
  holdup: null,
  writing: null,
  lostSince: null,
  refused: null,
  requestOutOfView: false,
  receipt: null,
  ...more,
})

const refused: Text = { literal: "No place for its process" }
const pause = { window: "session" as const, model: null, since: 1, until: 99, refusals: 0 }
const asking = request("p1")

const tagOf = (more: Partial<NowInput>): Now["_tag"] => nowOf(input(more))._tag

describe("nowOf", () => {
  it("tells each state of the table", () => {
    assert.strictEqual(tagOf({ lostSince: 5 }), "Lost")
    assert.strictEqual(tagOf({ refused }), "Refused")
    assert.strictEqual(tagOf({ session: sessionWith(running, { pending: [asking] }) }), "NeedsMe")
    assert.strictEqual(tagOf({ holdup }), "Holdup")
    assert.strictEqual(tagOf({ session: sessionWith(running, { pause }) }), "Paused")
    assert.strictEqual(
      tagOf({
        session: sessionWith(running, {
          delay: { _tag: "Retrying", attempt: 2, of: 10, at: 50, status: 529 },
        }),
      }),
      "Retrying",
    )
    assert.strictEqual(
      tagOf({ session: sessionWith(running, { delay: { _tag: "Compacting", since: 3 } }) }),
      "Compacting",
    )
    assert.strictEqual(
      tagOf({
        session: sessionWith(session("s", "t", "idle", { started: false }), {
          awaitsPlace: { since: 1, working: 4, atOnce: 4 },
        }),
      }),
      "Held",
    )
    assert.strictEqual(tagOf({ session: session("s", "t", "interrupted") }), "Interrupted")
    assert.strictEqual(tagOf({ session: session("s", "t", "failed") }), "Failed")
    assert.strictEqual(tagOf({}), "Working")
    assert.strictEqual(
      tagOf({ session: session("s", "t", "idle"), tasks: [task("a")] }),
      "Background",
    )
    assert.strictEqual(tagOf({ session: session("s", "t", "idle", { stoppedAt: 7 }) }), "Stopped")
    assert.strictEqual(tagOf({ session: session("s", "t", "idle") }), "Ready")
    assert.strictEqual(tagOf({ session: session("s", "t", "idle", { started: false }) }), "New")
  })

  it("keeps the first row of the table for every pair that holds at once", () => {
    // One condition per row of the table, in its order; each sets only its own fields.
    const rows: ReadonlyArray<{
      readonly tag: Now["_tag"]
      readonly session?: Partial<Session>
      readonly rest?: Partial<NowInput>
    }> = [
      { tag: "Lost", rest: { lostSince: 5 } },
      { tag: "Refused", rest: { refused } },
      { tag: "NeedsMe", session: { pending: [asking] } },
      { tag: "Holdup", rest: { holdup } },
      { tag: "Paused", session: { status: "running", pause } },
      {
        tag: "Retrying",
        session: { delay: { _tag: "Retrying", attempt: 2, of: 10, at: 50, status: 529 } },
      },
      { tag: "Compacting", session: { delay: { _tag: "Compacting", since: 3 } } },
      { tag: "Held", session: { awaitsPlace: { since: 1, working: 4, atOnce: 4 } } },
      { tag: "Interrupted", session: { status: "interrupted" } },
      { tag: "Failed", session: { status: "failed" } },
      { tag: "Working", session: { status: "running" } },
      { tag: "Background", rest: { tasks: [task("a")] } },
      { tag: "Stopped", session: { stoppedAt: 7 } },
      { tag: "Ready", session: { started: true } },
      { tag: "New" },
    ]
    const base = session("s", "t", "idle", { started: false })
    // Two conditions that set one field to two values cannot hold at once (a status, a delay).
    const clash = (a: object | undefined, b: object | undefined) =>
      Object.entries(a ?? {}).some(
        ([key, value]) => key in (b ?? {}) && (b as Record<string, unknown>)[key] !== value,
      )
    let pairs = 0
    rows.forEach((first, i) => {
      for (const second of rows.slice(i + 1)) {
        if (clash(first.session, second.session) || clash(first.rest, second.rest)) continue
        pairs += 1
        const got = tagOf({
          session: sessionWith(base, { ...first.session, ...second.session }),
          ...first.rest,
          ...second.rest,
        })
        assert.strictEqual(got, first.tag, `${first.tag} with ${second.tag}`)
      }
    })
    // Every pair but the six that clash: Paused with Interrupted and Failed, Retrying with
    // Compacting, and Interrupted, Failed and Working with one another.
    assert.strictEqual(pairs, (rows.length * (rows.length - 1)) / 2 - 6)
  })

  it("keeps the first that holds when two hold at once", () => {
    const waiting = sessionWith(running, { pending: [asking], pause })
    // The connection lost wins over all: nothing else is sure.
    assert.strictEqual(tagOf({ session: waiting, lostSince: 1, refused }), "Lost")
    // A refusal of mine beats what the session waits on, for its few seconds.
    assert.strictEqual(tagOf({ session: waiting, refused }), "Refused")
    // A request beats what Claude waits on and the limit.
    assert.strictEqual(tagOf({ session: waiting, holdup }), "NeedsMe")
    // What Claude waits on beats the limit and the work.
    assert.strictEqual(tagOf({ session: sessionWith(running, { pause }), holdup }), "Holdup")
    // A paused turn beats a retry the API asked for.
    assert.strictEqual(
      tagOf({
        session: sessionWith(running, {
          pause,
          delay: { _tag: "Retrying", attempt: 1, of: 10, at: 50, status: null },
        }),
      }),
      "Paused",
    )
    // Work under way beats the tasks of the background.
    assert.strictEqual(tagOf({ tasks: [task("a")] }), "Working")
    // Tasks of the background beat a session I stopped.
    assert.strictEqual(
      tagOf({ session: session("s", "t", "idle", { stoppedAt: 7 }), tasks: [task("a")] }),
      "Background",
    )
  })

  it("says who asks: Claude, or the subagent of the request", () => {
    const fromAgent = new PermissionRequest({ ...asking, task: "a" })
    const now = nowOf(
      input({
        session: sessionWith(running, { pending: [fromAgent, request("p2")] }),
        tasks: [task("a", { kind: "agent", label: "Find the senders" })],
        requestOutOfView: true,
      }),
    )
    assert.deepStrictEqual(now._tag === "NeedsMe" ? [now.asker, now.count, now.away] : null, [
      "Find the senders",
      2,
      true,
    ])
    const own = nowOf(input({ session: sessionWith(running, { pending: [asking] }) }))
    assert.strictEqual(own._tag === "NeedsMe" ? own.asker : "", null)
  })

  it("says what Claude works on: the call that runs, then what it writes", () => {
    const items = itemsOf(
      entries(new UserMessage({ text: "go" }), new ToolUse({ id: "r", tool: "Read", input: {} })),
    )
    const onCall = nowOf(input({ items, turnSince: 42 }))
    assert.deepStrictEqual(
      onCall._tag === "Working" && typeof onCall.on === "object" && onCall.on !== null
        ? [onCall.on.use.id, onCall.since]
        : null,
      ["r", 42],
    )
    const writing = nowOf(input({ writing: "text" }))
    assert.strictEqual(writing._tag === "Working" ? writing.on : "", "writing")
    const thinking = nowOf(input({ writing: "thinking" }))
    assert.strictEqual(thinking._tag === "Working" ? thinking.on : "", "thinking")
    const nothing = nowOf(input())
    assert.strictEqual(nothing._tag === "Working" ? nothing.on : "", null)
  })

  it("tells why a turn failed, from its end", () => {
    const items = itemsOf(
      entries(
        new UserMessage({ text: "go" }),
        new TurnFinished({ error: "Overloaded", costUsd: null, durationMs: null }),
      ),
    )
    const now = nowOf(input({ session: session("s", "t", "failed"), items }))
    assert.strictEqual(now._tag === "Failed" ? now.reason : "", "Overloaded")
  })

  it("counts the background's tasks without a parent, or what the session counts after a restart", () => {
    const idle = session("s", "t", "idle")
    const tasks = [
      task("a"),
      task("b", { state: "paused" }),
      task("c", { parent: "a" }),
      task("d", { state: "done" }),
    ]
    const now = nowOf(input({ session: idle, tasks }))
    assert.strictEqual(now._tag === "Background" ? now.count : 0, 2)
    const restarted = nowOf(input({ session: sessionWith(idle, { background: 3 }) }))
    assert.strictEqual(restarted._tag === "Background" ? restarted.count : 0, 3)
  })
})

describe("nowTitleOf", () => {
  const title = (now: Now) => {
    const text = nowTitleOf(now)
    return "key" in text ? text.key : null
  }
  it("starts the tab's title with one of five words", () => {
    const key = (name: Parameters<typeof SessionsWebMessages.text>[0]) =>
      (SessionsWebMessages.text(name) as { readonly key: string }).key
    assert.strictEqual(
      title({ _tag: "NeedsMe", request: asking, count: 1, away: false, asker: null }),
      key("titleNeedsMe"),
    )
    assert.strictEqual(title({ _tag: "Holdup", holdup }), key("titleWorking"))
    assert.strictEqual(title({ _tag: "Background", count: 1 }), key("titleWorking"))
    assert.strictEqual(title({ _tag: "Failed", reason: null }), key("titleFailed"))
    assert.strictEqual(title({ _tag: "Interrupted" }), key("titleStopped"))
    assert.strictEqual(title({ _tag: "Stopped", at: 1, receipt: null }), key("titleStopped"))
    assert.strictEqual(title({ _tag: "Ready", receipt: null }), key("titleReady"))
    assert.strictEqual(title({ _tag: "New" }), key("titleReady"))
  })
})

describe("nowRowsOf", () => {
  it("lists the live tasks without a parent whose call is here, in order of birth", () => {
    const tasks = [
      task("late", { startedAt: 20 }),
      task("early", { startedAt: 10 }),
      task("inside", { parent: "early" }),
      task("over", { state: "failed" }),
      task("peer", { toolUse: "somewhere-else" }),
      task("unknown", { toolUse: null }),
    ]
    const calls = new Set(["late", "early", "inside", "over"])
    const { rows, elsewhere } = nowRowsOf(tasks, calls)
    assert.deepStrictEqual(
      rows.map((row) => row.id),
      ["early", "late"],
    )
    assert.strictEqual(elsewhere, 2)
  })
})

describe("shownRowsOf", () => {
  const rows = [task("a"), task("b"), task("c"), task("d")]
  it("shows every row when they fit", () => {
    assert.deepStrictEqual(shownRowsOf({ rows: rows.slice(0, 2), elsewhere: 1 }, 3), {
      rows: rows.slice(0, 2),
      elsewhere: 1,
      more: 0,
    })
  })
  it("keeps one place for `+ N more`, which counts every task left out", () => {
    const shown = shownRowsOf({ rows, elsewhere: 2 }, 3)
    assert.deepStrictEqual(
      shown.rows.map((row) => row.id),
      ["a", "b"],
    )
    assert.strictEqual(shown.elsewhere, 0)
    assert.strictEqual(shown.more, 4)
    // In a tile: one row, the more.
    assert.deepStrictEqual(shownRowsOf({ rows: rows.slice(0, 2), elsewhere: 0 }, 1), {
      rows: [],
      elsewhere: 0,
      more: 2,
    })
  })
})
