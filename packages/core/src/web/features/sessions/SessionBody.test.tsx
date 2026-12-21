// @vitest-environment happy-dom
import {
  AssistantText,
  literal,
  ME_GRANT,
  Notification,
  Session,
  SessionEntry,
  type SessionEvent,
  SessionTask,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { serverNow, setNowOffset, Toaster } from "@daive/sdk/ui"
import { glancingAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act, type ReactNode } from "react"
import { NoticeEffects } from "../notifications/index.ts"
import { SessionConversation } from "./components/SessionConversation.tsx"
import { SessionTile } from "./components/SessionTile.tsx"
import { shownSessionsAtom } from "./data/sessions.ts"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const session = (id: string, patch: Partial<Session> = {}) =>
  new Session({
    id,
    title: "Sign the outgoing webhooks",
    cwd: "/work/api",
    status: "idle",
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
    live: false,
    pending: [],
    queued: [],
    costUsd: 0.42,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    ...patch,
  })

const watching = new SessionTask({
  id: "t1",
  parent: null,
  toolUse: "t1",
  kind: "shell",
  label: "Watch the tests",
  detail: "pnpm test --watch",
  state: "working",
  background: true,
  cause: null,
  startedAt: 0,
  endedAt: null,
  usage: null,
  lastTool: null,
  summary: null,
  retry: null,
})

const numbered = (events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: index, event }))

const answered = numbered([
  new UserMessage({ text: "Sign the webhooks" }),
  new AssistantText({ text: "The body is signed." }),
  new TurnFinished({ error: null, costUsd: 0.42, durationMs: 4_000 }),
])

/** What `shownSessionsAtom` holds, written where the test reads it. */
const Shown = () => <output data-testid="shown">{useAtomValue(shownSessionsAtom).join(",")}</output>

/** The three surfaces that draw a session Daive holds, each with what tells it is there. */
const SURFACES: ReadonlyArray<readonly [string, ReactNode]> = [
  ["page", <SessionPage key="page" params={{ id: "s1" }} />],
  ["tile", <SessionTile key="tile" session="s1" actions={null} />],
  ["panel", <SessionConversation key="panel" session="s1" />],
]

afterEach(cleanup)

describe("a session's body", () => {
  for (const [surface, ui] of SURFACES) {
    it(`draws the conversation, the strips and the composer on the ${surface}`, async () => {
      const fake = makeFakeDaive()
      await fake.setSessions([session("s1", { status: "failed" })])
      await fake.addEntries("s1", answered)
      const mounted = await mountOn(
        fake,
        <>
          {ui}
          <Shown />
        </>,
      )
      const body = mounted.container.querySelector(`[data-surface="${surface}"]`)
      assert.isNotNull(body, "one body, drawn for its surface")
      assert.strictEqual(mounted.container.querySelectorAll("[data-surface]").length, 1)
      assert.include(body?.textContent ?? "", "The body is signed.")
      // What happened to the last answer, above the composer.
      assert.include(body?.textContent ?? "", "Retry")
      assert.isNotNull(body?.querySelector("textarea"))
      // Shown here, the session is looked at: what arrives about it is read, not toasted.
      const shown = mounted.container.querySelector('[data-testid="shown"]')
      assert.strictEqual(shown?.textContent, "s1")

      await mounted.show(<Shown />)
      assert.strictEqual(
        mounted.container.querySelector('[data-testid="shown"]')?.textContent,
        "",
        "it tells nothing once it is gone",
      )
    })
  }

  for (const [surface, ui] of SURFACES) {
    it(`draws the line « Now » and the tasks under way on the ${surface}`, async () => {
      const fake = makeFakeDaive()
      await fake.setSessions([session("s1", { background: 1 })])
      await fake.addEntries(
        "s1",
        numbered([
          new UserMessage({ text: "Run the tests in the background" }),
          new ToolUse({
            id: "t1",
            tool: "Bash",
            input: { command: "pnpm test --watch", run_in_background: true },
          }),
          new TurnFinished({ error: null, costUsd: 0.1, durationMs: 1_000 }),
        ]),
      )
      await fake.changeTasks("s1", {
        reset: true,
        put: [watching],
        gone: [],
        holdup: null,
      })
      const mounted = await mountOn(fake, ui)
      const body = mounted.container.querySelector(`[data-surface="${surface}"]`)
      const line = body?.querySelector('[data-now="Background"]')
      assert.isNotNull(line, "one line, which says the session works in the background")
      assert.include(line?.textContent ?? "", "1")
      // Its call is the task's line in the conversation, never folded into a group.
      assert.isNotNull(body?.querySelector('[data-task-call="t1"]'))
      // The task itself is a row under the line, which stops it in two presses.
      const rows = body?.querySelector('[data-testid="now-dock"] ul')
      assert.include(rows?.textContent ?? "", "Watch the tests")
      assert.isNotNull(rows?.querySelector('button[aria-label="Stop"]'))
    })
  }

  it("ends an answer on one line, its receipt, which tells its cost and duration", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    await fake.addEntries("s1", answered)
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const log = mounted.container.querySelector('[role="log"]')
    const lines = log?.querySelectorAll("[data-receipt]") ?? []
    assert.strictEqual(lines.length, 1, "a turn that edited and ran nothing still has its line")
    assert.include(lines[0]?.textContent ?? "", "$0.42")
    assert.strictEqual(
      (log?.textContent ?? "").split("$0.42").length - 1,
      1,
      "the cost is told once, on the receipt's line",
    )
  })

  it("counts down to the next try on the server's clock", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1", { status: "running", live: true })])
    await fake.addEntries("s1", numbered([new UserMessage({ text: "Sign the webhooks" })]))
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    try {
      // A sandbox's clock moved an hour on: the server's tries come by its time.
      await act(async () => setNowOffset(3_600_000))
      await fake.setSessions([
        session("s1", {
          status: "running",
          live: true,
          delay: { _tag: "Retrying", attempt: 2, of: 10, at: serverNow() + 45_000, status: 529 },
        }),
      ])
      const line = mounted.container.querySelector('[data-now="Retrying"]')
      assert.isNotNull(line)
      assert.include(line?.textContent ?? "", "in 45 s")
    } finally {
      await act(async () => setNowOffset(0))
    }
  })

  it("shows the messages kept for my word, which leave on Send all or one by one on Send now", async () => {
    const fake = makeFakeDaive()
    const queued = [
      { id: "m1", text: "Run the tests again", at: 1 },
      { id: "m2", text: "Then open the merge request", at: 2 },
    ]
    await fake.setSessions([session("s1", { status: "interrupted", queued, queueKept: true })])
    await fake.addEntries("s1", answered)
    fake.answer("ReleaseQueue", () => undefined)
    fake.answer("SendQueuedNow", () => undefined)
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const text = mounted.container.textContent ?? ""
    assert.include(text, "Kept since Daive restarted. Nothing leaves until I say so.")
    const list = mounted.container.querySelector('[aria-label="Queued messages"]')
    assert.include(list?.textContent ?? "", "Run the tests again")
    assert.include(list?.textContent ?? "", "Then open the merge request")
    // Each can move by its grip.
    assert.strictEqual(list?.querySelectorAll("[data-sort-handle]").length, 2)

    const button = (name: string) =>
      [...mounted.container.querySelectorAll("button")].find(
        (one) => one.textContent?.trim() === name || one.getAttribute("aria-label") === name,
      )
    await act(async () => button("Send all")?.click())
    await settle()
    assert.deepStrictEqual(fake.calls("ReleaseQueue"), [{ id: "s1", start: false }])
    const now = [...(list?.querySelectorAll("button") ?? [])].filter(
      (one) => one.textContent?.trim() === "Send now: stops the answer under way",
    )
    await act(async () => now[1]?.click())
    await settle()
    assert.deepStrictEqual(fake.calls("SendQueuedNow"), [{ id: "s1", message: "m2" }])

    // After a failed turn, it says so instead.
    await fake.setSessions([session("s1", { status: "failed", queued, queueKept: true })])
    assert.include(mounted.container.textContent ?? "", "Kept: the last turn failed.")
  })

  it("says what a new session is for on the page, and what the panel was given there", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1", { started: false }), session("s2", { started: false })])
    await fake.addEntries("s1", [])
    await fake.addEntries("s2", [])
    const page = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    assert.include(page.container.textContent, "Explain this repository to me")
    const panel = await mountOn(
      fake,
      <SessionConversation session="s2" intro="Write an agent with me" />,
    )
    assert.include(panel.container.textContent, "Write an agent with me")
    assert.notInclude(panel.container.textContent, "Explain this repository to me")
  })

  it("opens a task from a tile on the session's page, with the task beside", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1", { background: 1 })])
    await fake.addEntries(
      "s1",
      numbered([
        new UserMessage({ text: "Run the tests in the background" }),
        new ToolUse({
          id: "t1",
          tool: "Bash",
          input: { command: "pnpm test --watch", run_in_background: true },
        }),
        new TurnFinished({ error: null, costUsd: 0.1, durationMs: 1_000 }),
      ]),
    )
    await fake.changeTasks("s1", { reset: true, put: [watching], gone: [], holdup: null })
    fake.answer("ReadSessionTaskOutput", () => ({
      text: "",
      totalBytes: null,
      truncated: false,
      available: true,
    }))
    window.location.hash = "/sessions"
    const tile = await mountOn(fake, <SessionTile session="s1" actions={null} />)
    const open = [...tile.container.querySelectorAll('[data-testid="now-dock"] li button')].find(
      (button) => button.textContent?.trim() === "Open it beside",
    )
    assert.isDefined(open, "a tile's row opens its task too")
    await act(async () => (open as HTMLElement).click())
    assert.strictEqual(window.location.hash, "#/sessions/s1?task=t1")
    await cleanup()

    // The page it leads to opens that task beside, once, and the address forgets it.
    const page = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    await settle()
    assert.isNotNull(page.container.querySelector('[data-side="task:t1"]'))
    assert.strictEqual(window.location.hash, "#/sessions/s1")
  })

  it("draws two tiles of two sessions side by side, each told shown", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1"), session("s2")])
    await fake.addEntries("s1", answered)
    await fake.addEntries("s2", answered)
    const mounted = await mountOn(
      fake,
      <>
        <SessionTile session="s1" actions={null} />
        <SessionTile session="s2" actions={null} />
        <Shown />
      </>,
    )
    assert.strictEqual(mounted.container.querySelectorAll('[data-surface="tile"]').length, 2)
    assert.strictEqual(
      mounted.container.querySelector('[data-testid="shown"]')?.textContent,
      "s1,s2",
    )
  })
})

/** What `glancingAtom` holds: the places shown without being read. */
const Glanced = () => <output data-testid="glanced">{useAtomValue(glancingAtom).join(",")}</output>

describe("a tile shown without being read", () => {
  it("is glanced, not shown, with `marksRead: false`, and tells nothing once it is gone", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    await fake.addEntries("s1", answered)
    const mounted = await mountOn(
      fake,
      <>
        <SessionTile session="s1" actions={null} marksRead={false} />
        <Shown />
        <Glanced />
      </>,
    )
    const read = (id: string) =>
      mounted.container.querySelector(`[data-testid="${id}"]`)?.textContent
    // Not shown: what arrives about it is never read; glanced: no toast while the window has the focus.
    assert.strictEqual(read("shown"), "")
    assert.strictEqual(read("glanced"), "/sessions/s1")

    await mounted.show(
      <>
        <SessionTile session="s1" actions={null} />
        <Shown />
        <Glanced />
      </>,
    )
    assert.strictEqual(read("shown"), "s1", "opened, it is read as its page is")
    assert.strictEqual(read("glanced"), "")

    await mounted.show(
      <>
        <Shown />
        <Glanced />
      </>,
    )
    assert.strictEqual(read("shown"), "")
    assert.strictEqual(read("glanced"), "")
  })

  const waits = (id: string) =>
    new Notification({
      id,
      at: 1,
      source: "core",
      kind: "session.waiting",
      title: literal(`Waits ${id}`),
      body: null,
      level: "attention",
      href: "/sessions/s1",
      key: null,
      readAt: null,
    })

  it("toasts nothing and reads nothing about it while the window has the focus", async () => {
    const focused = { now: true }
    const hasFocus = document.hasFocus
    document.hasFocus = () => focused.now
    // On another page than the session's: what its page reads is not in the way.
    window.location.hash = "#/runs"
    try {
      const fake = makeFakeDaive()
      await fake.setSessions([session("s1")])
      await fake.addEntries("s1", answered)
      await fake.emit("WatchNotifications", [])
      const mounted = await mountOn(
        fake,
        <>
          <SessionTile session="s1" actions={null} marksRead={false} />
          <NoticeEffects />
          <Toaster />
        </>,
      )
      // The toaster is drawn last: its cards are the section's children.
      const toasts = () => mounted.container.querySelector("section:last-of-type")?.children.length
      const readOf = () =>
        fake
          .calls("MarkNotificationsRead")
          .map((call) => (call as { readonly payload: unknown }).payload ?? call)
      const touches = (id: string) =>
        readOf().some((payload) => {
          const { ids, href } = payload as {
            readonly ids?: ReadonlyArray<string>
            readonly href?: string
          }
          return (ids ?? []).includes(id) || href === "/sessions/s1"
        })

      await fake.emit("WatchNotifications", [waits("n1")])
      assert.strictEqual(toasts(), 0, "glanced with the focus: no toast")
      assert.isFalse(touches("n1"), "and it stays unread")

      focused.now = false
      await fake.emit("WatchNotifications", [waits("n2"), waits("n1")])
      assert.strictEqual(toasts(), 1, "without the focus, it toasts as anywhere else")
      assert.isFalse(touches("n2"), "still never read by the tile")
    } finally {
      document.hasFocus = hasFocus
    }
  })
})
