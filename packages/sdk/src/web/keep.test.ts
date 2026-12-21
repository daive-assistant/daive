import { assert, describe, it } from "@effect/vitest"
import {
  ME_GRANT,
  NARROWEST,
  PermissionRequest,
  Session,
  SessionOrigin,
} from "../contracts/index.ts"
import { keepById, keepSame } from "./keep.ts"

interface Thing {
  readonly id: string
  readonly value: number
}

const keepThings = keepSame<Thing>(
  (thing) => thing.id,
  (a, b) => a.value === b.value,
)

/** A list of things, `a` to …, each worth its place. */
const things = (...values: ReadonlyArray<number>): ReadonlyArray<Thing> =>
  values.map((value, index) => ({ id: String.fromCharCode(97 + index), value }))

describe("keepSame", () => {
  it("gives `before` itself when nothing changed", () => {
    const before = things(1, 2, 3)
    assert.strictEqual(keepThings(before, things(1, 2, 3)), before)
  })

  it("keeps the equal items as the very objects, and takes the changed ones", () => {
    const before = things(1, 2, 3)
    const next = things(1, 5, 3)
    const kept = keepThings(before, next)
    assert.notStrictEqual(kept, before)
    assert.strictEqual(kept[0], before[0])
    assert.strictEqual(kept[1], next[1])
    assert.strictEqual(kept[2], before[2])
  })

  it("follows the order and the members of `next`, by key", () => {
    const before = things(1, 2, 3)
    const next = [before[2], { id: "d", value: 4 }, { id: "a", value: 1 }] as ReadonlyArray<Thing>
    const kept = keepThings(before, next)
    assert.deepStrictEqual(
      kept.map((thing) => thing.id),
      ["c", "d", "a"],
    )
    assert.strictEqual(kept[2], before[0])
    // One gone: not `before`, though each left is.
    const shorter = keepThings(before, things(1, 2))
    assert.notStrictEqual(shorter, before)
    assert.strictEqual(shorter[1], before[1])
  })

  it("by morsels is the same as at once: whatever came in between, an unchanged item stays", () => {
    const first = things(1, 2, 3, 4)
    let shown = first
    for (const values of [
      [1, 2, 3, 4],
      [1, 9, 3, 4],
      [1, 9, 3, 4, 5],
      [1, 9, 3, 7, 5],
    ]) {
      shown = keepThings(shown, things(...values))
    }
    assert.strictEqual(shown[0], first[0])
    assert.strictEqual(shown[2], first[2])
    assert.deepStrictEqual(
      shown.map((thing) => thing.value),
      [1, 9, 3, 7, 5],
    )
  })
})

const session = (id: string, more: Partial<Session> = {}) =>
  new Session({
    id,
    title: "Fix the flaky test",
    cwd: "/work/api",
    status: "idle",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: null,
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 0,
    updatedAt: 0,
    started: true,
    live: false,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    ...more,
  })

/** For every field of a session, a value other than `session`'s. */
const CHANGED: { readonly [K in keyof typeof Session.fields]: Partial<Session> } = {
  id: {},
  title: { title: "Another title" },
  cwd: { cwd: "/work/web" },
  status: { status: "running" },
  model: { model: "opus" },
  effort: { effort: "high" },
  permissionMode: { permissionMode: "plan" },
  origin: { origin: new SessionOrigin({ plugin: "agents", kind: "agent-run" }) },
  run: { run: "run-1" },
  workspace: { workspace: "api" },
  worktree: { worktree: { path: "/work/api-fix", branch: "fix", owned: true } },
  result: { result: { verdict: null, data: { pr: 42 }, at: 1 } },
  outputForm: { outputForm: { form: { form: "text" }, specs: [], version: null } },
  readOutside: { readOutside: true },
  grant: { grant: NARROWEST },
  createdAt: { createdAt: 1 },
  updatedAt: { updatedAt: 1 },
  started: { started: false },
  live: { live: true },
  background: { background: 1 },
  pending: {
    pending: [
      new PermissionRequest({
        id: "r1",
        tool: "Bash",
        input: { command: "ls" },
        title: null,
        reason: null,
        preview: null,
      }),
    ],
  },
  queued: { queued: [{ id: "q1", text: "and then", at: 1 }] },
  queueKept: { queueKept: true },
  costUsd: { costUsd: 0.5 },
  lastWords: { lastWords: "Done." },
  lastTool: { lastTool: { tool: "Bash", target: "ls" } },
  stoppedAt: { stoppedAt: 1 },
  context: {
    context: {
      model: "opus",
      inputTokens: 1,
      cacheCreationTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 1,
      windowTokens: null,
    },
  },
  pause: { pause: { window: "session", model: null, since: 1, until: 2, refusals: 0 } },
  awaitsPlace: { awaitsPlace: { since: 1, working: 6, atOnce: 6 } },
  receipt: {
    receipt: {
      signal: "stale",
      files: 1,
      ran: 1,
      failed: 0,
      editedAfter: ["a.ts"],
      editedAfterCount: 1,
      check: { checks: ["test"], outcome: "passed", by: "claude", at: 1 },
    },
  },
  delay: { delay: { _tag: "Compacting", since: 1 } },
  sleep: {
    sleep: {
      id: "s-1",
      until: null,
      about: null,
      deadline: 2,
      from: { at: 0, id: "" },
      state: "asleep",
      since: 1,
      held: null,
      lost: false,
      wake: null,
    },
  },
  wakesInARow: { wakesInARow: 1 },
  listenedTo: { listenedTo: { at: 1, id: "e1" } },
  aloneUsed: { aloneUsed: ["probe.thing.conflicts>fix@probe.thing:1"] },
  letters: { letters: [{ from: "events", alone: false, text: "<daive-events" }] },
}

describe("keepById", () => {
  const keep = keepById(Session)

  it("gives the first value as it came", () => {
    const first = [session("a")]
    assert.strictEqual(keep(null, first), first)
  })

  it("gives `before` when a replay brings the same sessions, decoded again", () => {
    const before = [session("a"), session("b")]
    assert.strictEqual(keep(before, [session("a"), session("b")]), before)
  })

  it("keeps the sessions that did not change when another one does", () => {
    const before = [session("a"), session("b")]
    const kept = keep(before, [session("a"), session("b", { status: "running" })])
    assert.strictEqual(kept[0], before[0])
    assert.notStrictEqual(kept[1], before[1])
    assert.strictEqual(kept[1]?.status, "running")
  })

  it("keeps no session one field of which changed, whichever field", () => {
    for (const [field, change] of Object.entries(CHANGED)) {
      if (field === "id") continue
      const before = [session("a")]
      const kept = keep(before, [session("a", change)])
      assert.notStrictEqual(kept[0], before[0], `a change of ${field} was kept`)
    }
  })
})
