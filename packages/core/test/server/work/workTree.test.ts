import {
  literal,
  ME_GRANT,
  PermissionRequest,
  type RunningCommand,
  type RunStatus,
  type RunStepHead,
  type RunSummary,
  Session,
  SessionHoldup,
  SessionTask,
  WORK_NODES_AT_MOST,
  type WorkNode,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  type TasksOf,
  underRoot,
  type WorkSources,
  workOf,
} from "../../../src/server/work/index.ts"

/*
 * The tree of the work (spec 04, step 7): parents, a parent out of sight, states, `why`, the cap,
 * a run of the core's `session` kind folded into its session, and my own command.
 */

const NOW = 1_000_000

const session = (id: string, more: Partial<Session> = {}) =>
  new Session({
    id,
    title: `Session ${id}`,
    cwd: "/work/api",
    status: "idle",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: "api",
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 100,
    updatedAt: 200,
    started: true,
    live: false,
    pending: [],
    queued: [],
    costUsd: 0.5,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    ...more,
  })

const run = (id: string, status: RunStatus, more: Partial<RunSummary> = {}): RunSummary => ({
  id,
  subject: { kind: "agent", name: "fix-ci" },
  digest: "digest",
  label: literal("fix-ci"),
  targets: {},
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/work/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  sessions: [],
  status,
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: 1,
  startedAt: 2,
  endedAt: null,
  updatedAt: 20,
  ...more,
})

const task = (id: string, more: Partial<SessionTask> = {}) =>
  new SessionTask({
    id,
    parent: null,
    toolUse: null,
    kind: "agent",
    label: `Task ${id}`,
    detail: null,
    background: true,
    state: "working",
    cause: null,
    startedAt: 300,
    endedAt: null,
    usage: null,
    lastTool: null,
    summary: null,
    retry: null,
    ...more,
  })

const holdup = (more: Partial<SessionHoldup> = {}) =>
  new SessionHoldup({
    toolUse: "call-1",
    tool: "Bash",
    label: "pnpm test",
    task: null,
    since: 400,
    canBackground: true,
    ...more,
  })

const command = (startedAt = 500): RunningCommand => ({
  run: "command-run",
  command: "git status",
  request: null,
  startedAt,
  stdout: "",
  stderr: "",
})

const treeOf = (from: Partial<WorkSources>) =>
  workOf({
    runs: [],
    sessions: [],
    tasks: new Map(),
    commands: new Map(),
    steps: new Map(),
    ...from,
  })

const tasksOf = (entries: Record<string, TasksOf>) => new Map(Object.entries(entries))

const nodeOf = (nodes: ReadonlyMap<string, WorkNode>, id: string) => {
  const node = nodes.get(id)
  if (node === undefined) throw new Error(`no node ${id}`)
  return node
}

describe("workOf", () => {
  it("puts a run over its session, the session over its agent, the agent over its command", () => {
    const { nodes } = treeOf({
      runs: [run("r1", "running", { sessions: ["s1"] })],
      sessions: [session("s1", { run: "r1", status: "running" })],
      tasks: tasksOf({
        s1: {
          tasks: [task("a1"), task("c1", { kind: "shell", parent: "a1", label: "rg catch" })],
          holdup: null,
        },
      }),
    })
    assert.strictEqual(nodeOf(nodes, "run:r1").parent, null)
    assert.strictEqual(nodeOf(nodes, "session:s1").parent, "run:r1")
    assert.strictEqual(nodeOf(nodes, "task:s1/a1").parent, "session:s1")
    assert.strictEqual(nodeOf(nodes, "task:s1/c1").parent, "task:s1/a1")
    assert.deepStrictEqual(nodeOf(nodes, "task:s1/c1").title, { literal: "rg catch" })
    assert.strictEqual(nodeOf(nodes, "task:s1/c1").kind, "shell")
    assert.strictEqual(nodeOf(nodes, "run:r1").href, "/runs/r1")
    assert.strictEqual(nodeOf(nodes, "session:s1").href, "/sessions/s1")
  })

  it("tells what a run does now as its detail", () => {
    const now = { literal: "Round 7 · 3 failed" }
    const { nodes } = treeOf({ runs: [run("r1", "running", { now }), run("r2", "running")] })
    assert.deepStrictEqual(nodeOf(nodes, "run:r1").detail, now)
    assert.strictEqual(nodeOf(nodes, "run:r2").detail, null)
  })

  it("puts a child run under its parent, and a run launched from a session under it", () => {
    const { nodes } = treeOf({
      runs: [
        run("r1", "running"),
        run("r2", "running", { parent: "r1" }),
        run("r3", "running", {
          launchedBy: { _tag: "Session", session: "s1", toolUse: null, by: "me" },
        }),
      ],
      sessions: [session("s1")],
    })
    assert.strictEqual(nodeOf(nodes, "run:r2").parent, "run:r1")
    assert.strictEqual(nodeOf(nodes, "run:r3").parent, "session:s1")
  })

  it("leaves a node whose parent is out of sight at the root", () => {
    const { nodes } = treeOf({
      runs: [run("r2", "running", { parent: "gone" })],
      sessions: [session("s1", { run: "gone" })],
      tasks: tasksOf({ s1: { tasks: [task("t1", { parent: "unseen" })], holdup: null } }),
    })
    assert.strictEqual(nodeOf(nodes, "run:r2").parent, null)
    assert.strictEqual(nodeOf(nodes, "session:s1").parent, null)
    assert.strictEqual(nodeOf(nodes, "task:s1/t1").parent, "session:s1")
  })

  it("cuts a loop of parents at its oldest", () => {
    const { nodes } = treeOf({
      runs: [
        run("r1", "running", { parent: "r2", createdAt: 1, startedAt: 1 }),
        run("r2", "running", { parent: "r1", createdAt: 5, startedAt: 5 }),
      ],
    })
    assert.strictEqual(nodeOf(nodes, "run:r1").parent, null)
    assert.strictEqual(nodeOf(nodes, "run:r2").parent, "run:r1")
  })

  it("folds a run of the core's session kind into its one session", () => {
    const tree = treeOf({
      runs: [
        run("r1", "succeeded", {
          subject: { kind: "session", name: "new" },
          sessions: ["s1"],
          endedAt: 50,
        }),
      ],
      sessions: [session("s1", { run: "r1", status: "running" })],
    })
    assert.isFalse(tree.nodes.has("run:r1"))
    assert.strictEqual(nodeOf(tree.nodes, "session:s1").parent, null)
    assert.strictEqual(tree.folded.get("r1"), "session:s1")
    // Asked by its run, the tree is its session's.
    const shown = underRoot(tree, { _tag: "Run", id: "r1" }, NOW)
    assert.deepStrictEqual([...shown.keys()], ["session:s1"])
  })

  it("keeps a run of the session kind that has a child, or more than one session", () => {
    const { nodes } = treeOf({
      runs: [
        run("r1", "running", { subject: { kind: "session", name: "new" }, sessions: ["s1"] }),
        run("r2", "running", { parent: "r1" }),
        run("r3", "running", {
          subject: { kind: "session", name: "new" },
          sessions: ["s2", "s3"],
        }),
      ],
      sessions: [session("s1", { run: "r1" })],
    })
    assert.isTrue(nodes.has("run:r1"))
    assert.isTrue(nodes.has("run:r3"))
    assert.strictEqual(nodeOf(nodes, "session:s1").parent, "run:r1")
  })

  it("puts my own command under its session, as a command I can stop", () => {
    const { nodes } = treeOf({
      sessions: [session("s1")],
      commands: new Map([["s1", command()]]),
    })
    const mine = nodeOf(nodes, "task:s1/command")
    assert.deepStrictEqual(
      [mine.parent, mine.kind, mine.state, mine.can, mine.title],
      ["session:s1", "shell", "working", ["stop"], { literal: "git status" }],
    )
    // My command makes its session work.
    assert.strictEqual(nodeOf(nodes, "session:s1").state, "working")
  })
})

describe("the states", () => {
  it("follow the runs' table, a held approval needing me", () => {
    const { nodes } = treeOf({
      runs: [
        run("queued", "queued"),
        run("approval", "queued", {
          hold: {
            since: 1,
            rank: 0,
            notBefore: null,
            approval: true,
            tries: 0,
            note: literal("Waits for my yes"),
            changes: [],
          },
        }),
        run("forMe", "waiting", {
          waits: [{ _tag: "Reply", id: "w", since: 1, session: "s", reason: literal("Tell me") }],
        }),
        run("world", "waiting", {
          waits: [{ _tag: "Limit", id: "w", since: 1, session: "s", until: 5_000 }],
        }),
        run("paused", "interrupted", { paused: true, error: literal("Paused by me") }),
        run("cut", "interrupted"),
        run("ok", "succeeded", { endedAt: 30 }),
      ],
    })
    const states = Object.fromEntries(
      ["queued", "approval", "forMe", "world", "paused", "cut", "ok"].map((id) => [
        id,
        nodeOf(nodes, `run:${id}`).state,
      ]),
    )
    assert.deepStrictEqual(states, {
      queued: "held",
      approval: "needsMe",
      forMe: "needsMe",
      world: "waiting",
      paused: "waiting",
      cut: "stopped",
      ok: "done",
    })
    assert.deepStrictEqual(nodeOf(nodes, "run:approval").why, { literal: "Waits for my yes" })
    assert.deepStrictEqual(nodeOf(nodes, "run:forMe").why, { literal: "Tell me" })
    assert.deepStrictEqual(nodeOf(nodes, "run:world").why, {
      key: "core.work.limited",
      params: { time: 5_000 },
    })
    assert.strictEqual(nodeOf(nodes, "run:ok").endedAt, 30)
    assert.deepStrictEqual(nodeOf(nodes, "run:ok").can, [])
    assert.deepStrictEqual(nodeOf(nodes, "run:cut").can, ["stop"])
  })

  it("tell a session that asks, that waits for Claude's limit, that never started", () => {
    const { nodes } = treeOf({
      sessions: [
        session("asks", {
          status: "waiting",
          pending: [new PermissionRequest({ ...requestFields, tool: "Bash" })],
        }),
        session("question", {
          status: "waiting",
          pending: [new PermissionRequest({ ...requestFields, tool: "AskUserQuestion" })],
        }),
        session("limit", {
          status: "running",
          pause: { window: "session", model: null, since: 1, until: 9_000, refusals: 0 },
        }),
        session("new", { started: false }),
        session("idle"),
      ],
    })
    assert.strictEqual(nodeOf(nodes, "session:asks").state, "needsMe")
    assert.deepStrictEqual(nodeOf(nodes, "session:asks").why, {
      key: "core.work.asksToUse",
      params: { tool: "Bash" },
    })
    assert.deepStrictEqual(nodeOf(nodes, "session:question").why, {
      key: "core.work.asksQuestion",
    })
    assert.strictEqual(nodeOf(nodes, "session:limit").state, "waiting")
    assert.deepStrictEqual(nodeOf(nodes, "session:limit").why, {
      key: "core.work.limited",
      params: { time: 9_000 },
    })
    assert.strictEqual(nodeOf(nodes, "session:new").state, "held")
    assert.deepStrictEqual(nodeOf(nodes, "session:new").can, [])
    assert.strictEqual(nodeOf(nodes, "session:idle").state, "done")
    assert.strictEqual(nodeOf(nodes, "session:idle").endedAt, 200)
  })

  it("name what Claude waits on, a command or an agent that calls nothing", () => {
    const { nodes } = treeOf({
      sessions: [session("cmd", { status: "running" }), session("agent", { status: "running" })],
      tasks: tasksOf({
        cmd: { tasks: [], holdup: holdup() },
        agent: {
          tasks: [task("a1", { background: false })],
          holdup: holdup({
            tool: "Agent",
            label: "Review the error handling",
            task: null,
            canBackground: true,
          }),
        },
      }),
    })
    assert.deepStrictEqual(nodeOf(nodes, "session:cmd").why, {
      key: "core.work.runningOn",
      params: { label: "pnpm test" },
    })
    assert.deepStrictEqual(nodeOf(nodes, "session:cmd").can, ["stop", "background"])
    assert.deepStrictEqual(nodeOf(nodes, "session:agent").why, {
      key: "core.work.agentWorking",
      params: { label: "Review the error handling" },
    })
  })

  it("tell a delay before what Claude waits on", () => {
    const { nodes } = treeOf({
      sessions: [
        session("compacts", { status: "running", delay: { _tag: "Compacting", since: 1 } }),
        session("retries", {
          status: "running",
          delay: { _tag: "Retrying", attempt: 2, of: 10, at: 5, status: 529 },
        }),
      ],
      tasks: tasksOf({ compacts: { tasks: [], holdup: holdup() } }),
    })
    assert.deepStrictEqual(nodeOf(nodes, "session:compacts").why, { key: "core.work.compacting" })
    assert.deepStrictEqual(nodeOf(nodes, "session:retries").why, {
      key: "core.work.retrying",
      params: { attempt: 2, of: 10 },
    })
  })

  it("keep a session working while a task of its own lives after its turn", () => {
    const { nodes } = treeOf({
      sessions: [session("s1", { status: "idle", stoppedAt: 150 })],
      tasks: tasksOf({ s1: { tasks: [task("a1")], holdup: null } }),
    })
    assert.strictEqual(nodeOf(nodes, "session:s1").state, "working")
    assert.isNull(nodeOf(nodes, "session:s1").endedAt)
  })

  it("tell a task that tries again, one paused, one ended", () => {
    const { nodes } = treeOf({
      sessions: [session("s1")],
      tasks: tasksOf({
        s1: {
          tasks: [
            task("retry", { retry: { attempt: 3, of: 10, status: 529 } }),
            task("plain", { retry: { attempt: 1, of: 10, status: null } }),
            task("paused", { state: "paused" }),
            task("ended", {
              state: "failed",
              endedAt: 900,
              usage: { tokens: 48_000, tools: 12, durationMs: 60_000 },
            }),
          ],
          holdup: null,
        },
      }),
    })
    assert.deepStrictEqual(nodeOf(nodes, "task:s1/retry").why, {
      key: "core.sessions.taskRetrying",
      params: { status: 529, attempt: 3, of: 10 },
    })
    assert.deepStrictEqual(nodeOf(nodes, "task:s1/plain").why, {
      key: "core.sessions.taskRetryingPlain",
      params: { attempt: 1, of: 10 },
    })
    assert.strictEqual(nodeOf(nodes, "task:s1/paused").state, "waiting")
    const ended = nodeOf(nodes, "task:s1/ended")
    assert.deepStrictEqual(
      [ended.state, ended.endedAt, ended.usage, ended.can],
      ["failed", 900, { tokens: 48_000, costUsd: null }, []],
    )
  })
})

const requestFields = {
  id: "call-9",
  input: {},
  title: null,
  reason: null,
  preview: null,
}

describe("underRoot", () => {
  const tree = treeOf({
    runs: [
      run("live", "running", { sessions: ["s1"] }),
      run("old", "succeeded", { endedAt: NOW - 60_000, placement: placementIn("web") }),
      run("fresh", "succeeded", { endedAt: NOW - 2_000 }),
    ],
    sessions: [
      session("s1", { run: "live", status: "running" }),
      session("s2", { status: "idle", updatedAt: NOW - 3_600_000, workspace: "web" }),
    ],
    tasks: tasksOf({
      s1: {
        tasks: [task("a1"), task("done", { state: "done", endedAt: NOW - 30_000 })],
        holdup: null,
      },
    }),
  })

  it("Live: what lives, what just ended, and their ancestors", () => {
    const shown = underRoot(tree, { _tag: "Live" }, NOW)
    assert.sameMembers([...shown.keys()], ["run:live", "session:s1", "task:s1/a1", "run:fresh"])
    const longer = underRoot(tree, { _tag: "Live", recentMs: 120_000 }, NOW)
    assert.sameMembers(
      [...longer.keys()],
      ["run:live", "session:s1", "task:s1/a1", "task:s1/done", "run:fresh", "run:old"],
    )
  })

  it("Session and Run: all there is under them", () => {
    assert.sameMembers(
      [...underRoot(tree, { _tag: "Session", id: "s1" }, NOW).keys()],
      ["session:s1", "task:s1/a1", "task:s1/done"],
    )
    assert.sameMembers(
      [...underRoot(tree, { _tag: "Run", id: "live" }, NOW).keys()],
      ["run:live", "session:s1", "task:s1/a1", "task:s1/done"],
    )
    assert.strictEqual(underRoot(tree, { _tag: "Run", id: "nope" }, NOW).size, 0)
  })

  it("Workspace: what lives there and what ended less than a day ago", () => {
    assert.sameMembers(
      [...underRoot(tree, { _tag: "Workspace", id: "web" }, NOW).keys()],
      ["run:old", "session:s2"],
    )
  })

  it("holds 500 nodes at most, what lives first, the cut parents leaving their children roots", () => {
    const many = treeOf({
      sessions: [session("s1", { status: "running" })],
      tasks: tasksOf({
        s1: {
          tasks: Array.from({ length: 600 }, (_, index) =>
            index < 100
              ? task(`live${index}`)
              : task(`ended${index}`, { state: "done", endedAt: NOW - index }),
          ),
          holdup: null,
        },
      }),
    })
    const shown = underRoot(many, { _tag: "Session", id: "s1" }, NOW)
    assert.strictEqual(shown.size, WORK_NODES_AT_MOST)
    for (let index = 0; index < 100; index += 1) assert.isTrue(shown.has(`task:s1/live${index}`))
    // The most recent ended ones are kept; the oldest leave.
    assert.isTrue(shown.has("task:s1/ended100"))
    assert.isFalse(shown.has("task:s1/ended599"))
    assert.isTrue(shown.has("session:s1"))
  })
})

const stepHead = (key: string, more: Partial<RunStepHead> = {}): RunStepHead => ({
  key,
  parent: null,
  title: literal(`Step ${key}`),
  detail: null,
  state: "working",
  run: null,
  startedAt: 10,
  endedAt: null,
  error: null,
  print: "p",
  keptFrom: null,
  costUsd: null,
  took: null,
  seen: null,
  ...more,
})

const journal = (heads: ReadonlyArray<RunStepHead>) =>
  new Map(heads.map((head) => [head.key, head] as const))

describe("workOf, with the steps of runs", () => {
  it("puts each step under its block, a child run under the block of the step it does, titled by it", () => {
    const { nodes } = treeOf({
      runs: [run("w", "running"), run("c", "running", { parent: "w" })],
      steps: new Map([
        [
          "w",
          journal([
            stepHead("fix"),
            stepHead("fix[0]", { parent: "fix" }),
            stepHead("fix[0].review", { parent: "fix[0]", run: "c" }),
            stepHead("fix[1]", { parent: "fix", state: "done", endedAt: 20 }),
            stepHead("post", { state: "sending" }),
            stepHead("skip", { state: "skipped", endedAt: 12 }),
          ]),
        ],
      ]),
    })
    assert.strictEqual(nodeOf(nodes, "step:w/fix").parent, "run:w")
    assert.strictEqual(nodeOf(nodes, "step:w/fix").kind, "step")
    assert.deepStrictEqual(nodeOf(nodes, "step:w/fix").progress, { done: 1, total: 2 })
    assert.strictEqual(nodeOf(nodes, "step:w/fix[0]").parent, "step:w/fix")
    // The child run stands for its step: no node of its own for it.
    assert.isFalse(nodes.has("step:w/fix[0].review"))
    assert.strictEqual(nodeOf(nodes, "run:c").parent, "step:w/fix[0]")
    assert.deepStrictEqual(nodeOf(nodes, "run:c").title, literal("Step fix[0].review"))
    assert.strictEqual(nodeOf(nodes, "step:w/post").state, "working")
    assert.strictEqual(nodeOf(nodes, "step:w/skip").state, "done")
    assert.strictEqual(nodeOf(nodes, "step:w/fix[1]").endedAt, 20)
    assert.deepStrictEqual(nodeOf(nodes, "step:w/post").can, [])
    assert.strictEqual(nodeOf(nodes, "step:w/post").href, "/runs/w")
  })

  it("says a parent that waits works while a child of it works", () => {
    const { nodes } = treeOf({
      runs: [run("w", "waiting", { waitingForMe: false }), run("c", "running", { parent: "w" })],
      steps: new Map([
        [
          "w",
          journal([
            stepHead("loop", { state: "waiting" }),
            stepHead("loop[0].fix", { parent: "loop", run: "c" }),
          ]),
        ],
      ]),
    })
    assert.strictEqual(nodeOf(nodes, "run:c").parent, "step:w/loop")
    assert.strictEqual(nodeOf(nodes, "step:w/loop").state, "working")
    assert.strictEqual(nodeOf(nodes, "run:w").state, "working")
  })

  it("leaves out the steps of a run it does not show", () => {
    const { nodes } = treeOf({ steps: new Map([["gone", journal([stepHead("a")])]]) })
    assert.strictEqual(nodes.size, 0)
  })
})

function placementIn(workspace: string): RunSummary["placement"] {
  return { workspace, checkout: { _tag: "Main" }, path: `/work/${workspace}` }
}
