// @vitest-environment happy-dom
import {
  ME_GRANT,
  PermissionRequest,
  Session,
  SessionEntry,
  type SessionEvent,
  SessionNotice,
  SessionsMessages,
  SessionTask,
  ToolUse,
  UserMessage,
  type WorkNode,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const session = (patch: Partial<Session> = {}) =>
  new Session({
    id: "s1",
    title: "Sign the outgoing webhooks",
    cwd: "/work/api",
    status: "running",
    model: "opus",
    effort: "high",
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
    costUsd: 0.42,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    ...patch,
  })

const task = (patch: Partial<SessionTask> & Pick<SessionTask, "id" | "kind" | "label">) =>
  new SessionTask({
    parent: null,
    toolUse: `call-${patch.id}`,
    detail: null,
    state: "working",
    background: true,
    cause: null,
    startedAt: Date.now() - 3_000,
    endedAt: null,
    usage: null,
    lastTool: null,
    summary: null,
    retry: null,
    ...patch,
  })

const numbered = (events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: index, event }))

const receivers = task({ id: "a1", kind: "agent", label: "Check the receivers", detail: "Explore" })
const watching = task({
  id: "t1",
  kind: "shell",
  label: "pnpm test --watch",
  detail: "pnpm test --watch",
})

/** The conversation that started `tasks`, each by its own call. */
const startedBy = (tasks: ReadonlyArray<SessionTask>) =>
  numbered([
    new UserMessage({ text: "Sign the webhooks, and check that no receiver breaks." }),
    ...tasks.map(
      (one) =>
        new ToolUse({
          id: one.toolUse ?? "",
          tool: one.kind === "agent" ? "Agent" : "Bash",
          input:
            one.kind === "agent"
              ? { description: one.label, run_in_background: true }
              : { command: one.detail, run_in_background: true },
        }),
    ),
  ])

const click = async (element: Element | null | undefined) => {
  assert.isNotNull(element ?? null)
  await act(async () => (element as HTMLElement).click())
  await settle()
}

const buttonOf = (root: Element | null | undefined, words: string) =>
  [...(root?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent?.trim() === words,
  )

/** Opens the task `label` beside, from its row under the line. */
const openRow = async (container: HTMLElement, label: string) => {
  const row = [...container.querySelectorAll('[data-testid="now-dock"] li')].find(
    (one) => one.getAttribute("aria-label") === label,
  )
  await click(buttonOf(row, "Open it beside"))
}

afterEach(cleanup)

describe("the side of a task", () => {
  it("draws a subagent's thread, and answers its request from there", async () => {
    const fake = makeFakeDaive()
    const request = new PermissionRequest({
      id: "r1",
      tool: "Bash",
      input: { command: "pnpm vitest run receivers" },
      title: null,
      reason: null,
      preview: null,
      task: "a1",
    })
    await fake.setSessions([session({ status: "waiting", pending: [request] })])
    await fake.addEntries("s1", startedBy([receivers]))
    await fake.changeTasks("s1", { reset: true, put: [receivers], gone: [], holdup: null })
    await fake.changeTaskThread("s1", "a1", {
      from: 0,
      earlier: 0,
      entries: numbered([
        new UserMessage({ text: "Check that every receiver verifies the signature." }),
        new ToolUse({ id: "u1", tool: "Read", input: { file_path: "src/receivers.ts" } }),
      ]),
    })
    fake.answer("AnswerPermission", () => undefined)
    const { container } = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)

    await openRow(container, "Check the receivers")
    const side = container.querySelector('[data-side="task:a1"]')
    assert.isNotNull(side, "the task opens beside the conversation")
    assert.include(side?.querySelector("nav")?.textContent ?? "", "Check the receivers")
    const thread = side?.querySelector('[data-testid="task-thread"]')
    // What Claude asked it stays folded; what it did is drawn as the conversation draws it.
    assert.include(thread?.textContent ?? "", "What it was asked")
    assert.notInclude(thread?.textContent ?? "", "verifies the signature")
    assert.include(thread?.textContent ?? "", "receivers.ts")
    await click(buttonOf(thread, "What it was asked"))
    assert.include(thread?.textContent ?? "", "verifies the signature")

    // Its request waits at its end, on its own card: answered from there.
    assert.include(thread?.textContent ?? "", "It asks me")
    await click(buttonOf(thread, "Allow"))
    const answered = fake.calls("AnswerPermission")
    assert.strictEqual(answered.length, 1)
    assert.deepInclude(answered[0] as object, { id: "s1", requestId: "r1" })
  })

  it("follows a command's output while it shows, read again each second", async () => {
    const fake = makeFakeDaive()
    let printed = " DEV  v5.1.2\n"
    fake.answer("ReadSessionTaskOutput", () => ({
      text: printed,
      totalBytes: null,
      truncated: false,
      available: true,
    }))
    await fake.setSessions([session({ background: 1 })])
    await fake.addEntries("s1", startedBy([watching]))
    await fake.changeTasks("s1", { reset: true, put: [watching], gone: [], holdup: null })
    const { container } = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)

    await openRow(container, "pnpm test --watch")
    const log = () => container.querySelector('[data-side="task:t1"] [role="log"]')
    assert.include(log()?.textContent ?? "", "DEV  v5.1.2")
    printed += " Test Files  38 passed (38)\n"
    await act(async () => new Promise((done) => setTimeout(done, 1_200)))
    await settle()
    assert.include(log()?.textContent ?? "", "38 passed", "what it printed since comes in")
    const reads = fake.calls("ReadSessionTaskOutput")
    assert.isAtLeast(reads.length, 2)
    assert.deepStrictEqual(reads[0], { id: "s1", task: "t1" })

    // Closed, it reads nothing more.
    const before = fake.calls("ReadSessionTaskOutput").length
    await click(buttonOf(container.querySelector('[data-side="task:t1"]'), "Close the task"))
    assert.isNull(container.querySelector('[data-side="task:t1"]'))
    await act(async () => new Promise((done) => setTimeout(done, 1_200)))
    assert.strictEqual(fake.calls("ReadSessionTaskOutput").length, before)
  })

  it("stops everything from the overview: the answer and each task, not what they started", async () => {
    const fake = makeFakeDaive()
    fake.answer("StopWork", () => undefined)
    await fake.setSessions([session({ background: 1 })])
    await fake.addEntries("s1", startedBy([receivers]))
    await fake.changeTasks("s1", { reset: true, put: [receivers], gone: [], holdup: null })
    const node = (id: string, parent: string | null, title: string): WorkNode => ({
      id,
      parent,
      kind: parent === null ? "session" : "agent",
      title: { literal: title },
      detail: null,
      state: "working",
      why: null,
      startedAt: 0,
      endedAt: null,
      progress: null,
      usage: null,
      href: null,
      can: ["stop"],
    })
    await fake.emit("WatchWork", {
      reset: true,
      put: [
        node("session:s1", null, "Sign the outgoing webhooks"),
        node("task:s1/a1", "session:s1", "Check the receivers"),
        node("task:s1/a2", "task:s1/a1", "pnpm vitest run receivers"),
      ],
      gone: [],
    })
    const { container } = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    await click(buttonOf(container, "Open the overview"))
    const overview = container.querySelector('[data-side="core:overview"]')
    assert.include(
      overview?.querySelector('[data-testid="overview-work"]')?.textContent ?? "",
      "Check the receivers",
    )

    await click(buttonOf(overview, "Stop everything"))
    assert.strictEqual(fake.calls("StopWork").length, 0, "the first press only asks")
    await click(buttonOf(overview, "Stop everything?"))
    assert.sameMembers(
      fake.calls("StopWork").map((call) => (call as { readonly id: string }).id),
      ["session:s1", "task:s1/a1"],
    )

    // A task of the tree opens beside, in place of the overview.
    await click(overview?.querySelector('[data-work-id="task:s1/a1"] [data-row]'))
    assert.isNotNull(container.querySelector('[data-side="task:a1"]'))
  })

  it("says when the work under way cannot be read, and reads it again on Try again", async () => {
    localStorage.clear()
    const fake = makeFakeDaive()
    fake.failing("WatchWork", new Error("The work could not be listed"))
    await fake.setSessions([session({ background: 1 })])
    await fake.addEntries("s1", startedBy([receivers]))
    await fake.changeTasks("s1", { reset: true, put: [receivers], gone: [], holdup: null })
    const { container } = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    await click(buttonOf(container, "Open the overview"))
    const work = () => container.querySelector('[data-testid="overview-work"]')
    assert.include(work()?.textContent ?? "", "The work under way cannot be read.")
    // The conversation stays whole.
    assert.isNotNull(container.querySelector('[data-task-call="call-a1"]'))

    fake.failing("WatchWork", null)
    await fake.emit("WatchWork", {
      reset: true,
      put: [
        {
          id: "session:s1",
          parent: null,
          kind: "session",
          title: { literal: "Sign the outgoing webhooks" },
          detail: null,
          state: "working",
          why: null,
          startedAt: 0,
          endedAt: null,
          progress: null,
          usage: null,
          href: null,
          can: [],
        },
        {
          id: "task:s1/a1",
          parent: "session:s1",
          kind: "agent",
          title: { literal: "Check the receivers" },
          detail: null,
          state: "working",
          why: null,
          startedAt: 0,
          endedAt: null,
          progress: null,
          usage: null,
          href: null,
          can: [],
        },
      ] satisfies ReadonlyArray<WorkNode>,
      gone: [],
    })
    await click(buttonOf(work(), "Try again"))
    assert.notInclude(work()?.textContent ?? "", "cannot be read")
    assert.include(work()?.textContent ?? "", "Check the receivers")
  })

  it("tells in the overview when Claude Code last made room in the conversation", async () => {
    localStorage.clear()
    const fake = makeFakeDaive()
    await fake.setSessions([session({ status: "idle" })])
    await fake.addEntries(
      "s1",
      numbered([
        new UserMessage({ text: "Sign the webhooks" }),
        new SessionNotice({
          level: "info",
          text: SessionsMessages.text("compacted", { before: 168_000, after: 41_000 }),
        }),
      ]),
    )
    const { container } = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    await click(buttonOf(container, "Open the overview"))
    const overview = container.querySelector('[data-side="core:overview"]')
    assert.strictEqual(
      overview?.querySelector('[data-testid="overview-compaction"]')?.textContent,
      "Made room in the conversation: 168K tokens became 41K",
    )
  })

  it("tells nothing of room made in a conversation where Claude Code made none", async () => {
    localStorage.clear()
    const fake = makeFakeDaive()
    await fake.setSessions([session({ status: "idle" })])
    await fake.addEntries("s1", numbered([new UserMessage({ text: "Sign the webhooks" })]))
    const { container } = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    await click(buttonOf(container, "Open the overview"))
    const overview = container.querySelector('[data-side="core:overview"]')
    assert.isNotNull(overview)
    assert.isNull(overview?.querySelector('[data-testid="overview-compaction"]'))
  })
})
