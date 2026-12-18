// @vitest-environment happy-dom
// React reads the hook that counts its renders when it loads: before anything that loads it.
import "./redrawsCounter.ts"

import {
  AssistantText,
  ME_GRANT,
  Session,
  SessionEntry,
  type SessionEvent,
  SessionTask,
  TaskEnded,
  ToolResult,
  ToolUse,
  UserMessage,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import SessionPage from "./pages/SessionPage.tsx"
import { rendersOf, resetRenders } from "./redrawsCounter.ts"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const session = (id: string) =>
  new Session({
    id,
    title: "Sign the outgoing webhooks",
    cwd: "/work/api",
    status: "running",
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
    live: true,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
  })

const task = (
  id: string,
  more: Partial<{ tools: number; state: "working" | "done"; lastTool: string }> = {},
) =>
  new SessionTask({
    id,
    parent: null,
    toolUse: id,
    kind: "agent",
    label: `Check ${id}`,
    detail: "Explore",
    state: more.state ?? "working",
    background: true,
    cause: null,
    startedAt: 0,
    endedAt: null,
    usage: { tokens: 0, tools: more.tools ?? 0, durationMs: 0 },
    lastTool: more.lastTool ?? null,
    summary: null,
    retry: null,
  })

const agent = (id: string) =>
  new ToolUse({
    id,
    tool: "Agent",
    input: { description: `Check ${id}`, prompt: "Look", run_in_background: true },
  })

const numbered = (events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: index, event }))

/** The codes of the margin beside each row, in order. */
const gutters = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>("[data-row]")].map((row) => ({
    first: row.dataset.first,
    code: row.dataset.gutter ?? "",
  }))

afterEach(cleanup)

describe("the threads in the margin", () => {
  it("runs a subagent of the background from its call down to the line « Now », then back on its end", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    await fake.addEntries(
      "s1",
      numbered([
        new UserMessage({ text: "Sign the webhooks" }),
        new AssistantText({ text: "I look for the senders." }),
        agent("a"),
        new AssistantText({ text: "The body is sent unsigned." }),
      ]),
    )
    await fake.changeTasks("s1", { reset: true, put: [task("a")], gone: [], holdup: null })
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const codes = gutters(mounted.container)
    assert.deepInclude(codes, { first: "3", code: "1<a~" }, "it leaves from its call")
    assert.deepInclude(codes, { first: "4", code: "1=a~" }, "it runs beside the text")
    assert.strictEqual(codes.at(-1)?.code, "1=a~", "down to the line « Now »")
    assert.deepInclude(codes, { first: "1", code: "" }, "nothing above its call")

    await fake.addEntries("s1", [
      new SessionEntry({
        seq: 5,
        at: 5,
        event: new TaskEnded({
          task: "a",
          run: null,
          toolUse: "a",
          kind: "agent",
          label: "Check a",
          state: "done",
          cause: null,
          summary: "One sender.",
          durationMs: 64_000,
        }),
      }),
    ])
    await fake.changeTasks("s1", {
      reset: false,
      put: [task("a", { state: "done" })],
      gone: [],
      holdup: null,
    })
    const after = gutters(mounted.container)
    assert.deepInclude(after, { first: "5", code: "1>a" }, "it comes back on its end line")
    assert.strictEqual(after.at(-1)?.code, "", "nothing runs below it")
  })

  it("bundles the third thread on, and opens the overview from the bundle", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    await fake.addEntries(
      "s1",
      numbered([
        new UserMessage({ text: "Check every receiver" }),
        agent("a"),
        agent("b"),
        agent("c"),
        agent("d"),
        new AssistantText({ text: "Four of them run." }),
      ]),
    )
    await fake.changeTasks("s1", {
      reset: true,
      put: ["a", "b", "c", "d"].map((id) => task(id)),
      gone: [],
      holdup: null,
    })
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    assert.deepInclude(gutters(mounted.container), { first: "6", code: "1=a~ 2=b~ 3=*2~" })
    const bundle = mounted.container.querySelector<HTMLElement>("[data-thread-bundle]")
    assert.isNotNull(bundle)
    await act(async () => bundle?.click())
    assert.include(mounted.container.textContent, "Overview")
  })

  it("draws no row of the conversation again while three subagents progress", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    await fake.addEntries(
      "s1",
      numbered([
        new UserMessage({ text: "Check every receiver" }),
        agent("a"),
        agent("b"),
        agent("c"),
        new AssistantText({ text: "Three of them run." }),
      ]),
    )
    await fake.changeTasks("s1", {
      reset: true,
      put: ["a", "b", "c"].map((id) => task(id)),
      gone: [],
      holdup: null,
    })
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const before = gutters(mounted.container)
    resetRenders()
    for (let step = 1; step <= 4; step++) {
      for (const id of ["a", "b", "c"]) {
        await fake.changeTasks("s1", {
          reset: false,
          put: [task(id, { tools: step })],
          gone: [],
          holdup: null,
        })
      }
    }
    assert.isAbove(rendersOf("NowDock"), 0, "the line and its rows tell the progress")
    assert.strictEqual(rendersOf("TurnView"), 0)
    assert.strictEqual(rendersOf("RowView"), 0)
    // The calls are dots in the margin of the row being written, nowhere else: three at most each.
    const after = gutters(mounted.container)
    assert.strictEqual(after.at(-1)?.code, "1=a~.3 2=b~.3 3=c~.3")
    assert.deepStrictEqual(after.slice(0, -1), before.slice(0, -1), "no other row moved")
    assert.isAtMost(rendersOf("Gutter"), 9, "its gutter alone, once per code it took")
  })
})

const thread = (calls: ReadonlyArray<readonly [string, string]>) =>
  numbered([
    new UserMessage({ text: "Find the receivers" }),
    ...calls.flatMap(([tool, file], index) => [
      new ToolUse({ id: `u${index}`, tool, input: { file_path: file } }),
      new ToolResult({ id: `u${index}`, isError: false, text: "ok" }),
    ]),
  ])

/** Clicks the thread beside the row that holds `first` to `last` (`""`: the row being written). */
const openedBy = async (container: HTMLElement, first: string, last: string) => {
  const row = [...container.querySelectorAll<HTMLElement>("[data-row]")].find(
    (one) => one.dataset.first === first && one.dataset.last === last,
  )
  const seg = row?.querySelector<HTMLElement>("[data-thread-seg]")
  assert.isNotNull(seg ?? null, `a thread passes beside the row ${first}`)
  await act(async () => seg?.click())
  await settle()
}

describe("the calls of a subagent, ticks of its thread", () => {
  const start = async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    await fake.addEntries(
      "s1",
      numbered([
        new UserMessage({ text: "Check the receivers" }),
        agent("a"),
        new AssistantText({ text: "It reads the receivers." }),
        new AssistantText({ text: "I wait for it." }),
      ]),
    )
    // What the tab finds already done when it opens is no tick.
    await fake.changeTasks("s1", {
      reset: true,
      put: [task("a", { tools: 4, lastTool: "Read" })],
      gone: [],
      holdup: null,
    })
    await fake.changeTaskThread("s1", "a", {
      from: 0,
      earlier: 0,
      entries: thread([
        ["Read", "src/one.ts"],
        ["Read", "src/two.ts"],
        ["Read", "src/three.ts"],
        ["Read", "src/four.ts"],
        ["Read", "src/five.ts"],
      ]),
    })
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    return { fake, ...mounted }
  }

  it("marks a call seen live on the row being written, and none that the tab found done", async () => {
    const { fake, container } = await start()
    assert.strictEqual(gutters(container).at(-1)?.code, "1=a~", "none for the 4 found")
    await fake.changeTasks("s1", {
      reset: false,
      put: [task("a", { tools: 5, lastTool: "Read" })],
      gone: [],
      holdup: null,
    })
    assert.strictEqual(gutters(container).at(-1)?.code, "1=a~.1")
    assert.deepInclude(gutters(container), { first: "4", code: "1=a~" }, "the rows above stay")
  })

  it("opens the agent after the call it made when I clicked, and at its end before any", async () => {
    const { fake, container } = await start()
    await fake.changeTasks("s1", {
      reset: false,
      put: [task("a", { tools: 5, lastTool: "Read" })],
      gone: [],
      holdup: null,
    })
    // Beside a row written before its call was seen: the end, no mark.
    await openedBy(container, "4", "4")
    assert.isNotNull(container.querySelector('[data-testid="task-thread"]'))
    assert.isNull(container.querySelector('[data-testid="thread-here"]'))

    await openedBy(container, "4.5", "")
    const here = container.querySelector('[data-testid="thread-here"]')
    assert.isNotNull(here, "beside the row being written")
    assert.include(here?.textContent, "Here when Claude wrote this")
    assert.include(here?.previousElementSibling?.textContent, "five.ts", "after its fifth call")
    assert.isNull(here?.nextElementSibling, "nothing after it")
  })

  it("says nothing when the thread does not tell the call it names", async () => {
    const { fake, container } = await start()
    await fake.changeTasks("s1", {
      reset: false,
      put: [task("a", { tools: 5, lastTool: "Grep" })],
      gone: [],
      holdup: null,
    })
    await openedBy(container, "4.5", "")
    assert.isNotNull(container.querySelector('[data-testid="task-thread"]'))
    assert.isNull(container.querySelector('[data-testid="thread-here"]'))
  })
})
