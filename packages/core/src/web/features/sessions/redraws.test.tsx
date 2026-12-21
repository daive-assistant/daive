// @vitest-environment happy-dom
// React reads the hook that counts its renders when it loads: before anything that loads it.
import "./redrawsCounter.ts"

import {
  AssistantText,
  ME_GRANT,
  PermissionAsked,
  PermissionRequest,
  Session,
  type SessionDraft,
  SessionEntry,
  type SessionEvent,
  SessionNotice,
  type SessionStatus,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { SessionConversation } from "./components/SessionConversation.tsx"
import { SessionLink } from "./components/SessionLink.tsx"
import SessionPage from "./pages/SessionPage.tsx"
import { rendersOf, resetRenders } from "./redrawsCounter.ts"
import {
  Counted,
  cleanup,
  type FakeDaive,
  makeFakeDaive,
  mountOn,
  type Renders,
} from "./redrawsHarness.tsx"

const session = (
  id: string,
  updatedAt = 0,
  more: Partial<{
    status: SessionStatus
    workspace: string
    pending: ReadonlyArray<PermissionRequest>
  }> = {},
) =>
  new Session({
    id,
    title: `Session ${id}`,
    cwd: "/work/api",
    status: more.status ?? "idle",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: (more.workspace ?? null) as never,
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 0,
    updatedAt,
    started: true,
    live: false,
    pending: more.pending ?? [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
  })

/** A conversation of `turns` turns: my message, Claude's answer, its end. */
const conversation = (turns: number): ReadonlyArray<SessionEntry> => {
  const events: Array<SessionEvent> = []
  for (let turn = 1; turn <= turns; turn++) {
    events.push(
      new UserMessage({ text: `Question ${turn}` }),
      new AssistantText({ text: `Answer ${turn}` }),
      new TurnFinished({ error: null, costUsd: null, durationMs: 1 }),
    )
  }
  return numbered(1, events)
}

/** `events` as entries, numbered from `from`. */
const numbered = (from: number, events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: from + index, at: index, event }))

const draft = (text: string): SessionDraft => ({ block: "text", text, at: 0 })

const read = (id: string) => new ToolUse({ id, tool: "Read", input: { file_path: `/work/${id}` } })

/** The two roots that draw a conversation: the session's page, and the conversation alone. */
const ROOTS = {
  page: (renders: Renders) => (
    <Counted name="page" renders={renders}>
      <SessionPage params={{ id: "s1" }} />
    </Counted>
  ),
  conversation: (renders: Renders) => (
    <Counted name="conversation" renders={renders}>
      <SessionConversation session="s1" />
    </Counted>
  ),
} as const

/** The first element under `container` whose own text is `text`. */
const paragraph = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll("p")].find((one) => one.textContent === text)

/** Claude answers a 41st question of a conversation of 40 turns, the session running. */
const writing = async (fake: FakeDaive) => {
  await fake.setSessions([session("s1", 0, { status: "running" }), session("s2")])
  await fake.addEntries("s1", [
    ...conversation(40),
    ...numbered(121, [new UserMessage({ text: "Question 41" })]),
  ])
}

afterEach(cleanup)

describe("what another session's changes redraw", () => {
  for (const [name, root] of Object.entries(ROOTS)) {
    it(`draws nothing again of the ${name} when another session publishes 50 times`, async () => {
      const fake = makeFakeDaive()
      const renders: Renders = new Map()
      await fake.setSessions([session("s1"), session("s2")])
      await fake.addEntries("s1", conversation(40))
      const mounted = await mountOn(fake, root(renders))
      assert.include(mounted.container.textContent, "Answer 40")
      renders.clear()

      for (let change = 1; change <= 50; change++) {
        await fake.setSessions([session("s1"), session("s2", change)])
      }
      assert.strictEqual(renders.get(name) ?? 0, 0)

      // Its own session changing is still drawn.
      await fake.setSessions([session("s1", 1), session("s2", 50)])
      assert.isAbove(renders.get(name) ?? 0, 0)
    })
  }

  it("draws a session's link again only when its own session changes", async () => {
    const fake = makeFakeDaive()
    const renders: Renders = new Map()
    await fake.setSessions([session("s1"), session("s2")])
    const mounted = await mountOn(
      fake,
      <Counted name="link" renders={renders}>
        <SessionLink session="s1" />
      </Counted>,
    )
    assert.include(mounted.container.textContent, "Session s1")
    renders.clear()

    for (let change = 1; change <= 50; change++) {
      await fake.setSessions([session("s1"), session("s2", change)])
    }
    assert.strictEqual(renders.get("link") ?? 0, 0)

    await fake.setSessions([
      new Session({ ...session("s1", 1), title: "Fix the invoice" }),
      session("s2", 50),
    ])
    assert.isAbove(renders.get("link") ?? 0, 0)
    assert.include(mounted.container.textContent, "Fix the invoice")
  })

  it("keeps a finished paragraph's node while entries arrive and another session moves", async () => {
    const fake = makeFakeDaive()
    const renders: Renders = new Map()
    await fake.setSessions([session("s1"), session("s2")])
    await fake.addEntries("s1", conversation(3))
    const mounted = await mountOn(fake, ROOTS.page(renders))
    const first = paragraph(mounted.container, "Answer 1")
    assert.isDefined(first)
    await fake.addEntries("s1", conversation(4).slice(9))
    await fake.setSessions([session("s1"), session("s2", 1)])
    assert.include(mounted.container.textContent, "Answer 4")
    assert.strictEqual(paragraph(mounted.container, "Answer 1"), first)
  })

  it("reads nothing again when I go away and come back within a minute", async () => {
    const fake = makeFakeDaive()
    const renders: Renders = new Map()
    await fake.setSessions([session("s1")])
    await fake.addEntries("s1", conversation(2))
    const mounted = await mountOn(fake, ROOTS.page(renders))
    assert.strictEqual(fake.subscriptions("WatchSession", "s1"), 1)
    await mounted.show(null)
    await mounted.show(ROOTS.page(renders))
    assert.include(mounted.container.textContent, "Answer 2")
    assert.strictEqual(fake.subscriptions("WatchSession", "s1"), 1)
  })
})

describe("what a draft redraws", () => {
  for (const [name, root] of Object.entries(ROOTS)) {
    it(`draws the block written alone, on the ${name}`, async () => {
      const fake = makeFakeDaive()
      await writing(fake)
      const mounted = await mountOn(fake, root(new Map()))
      await fake.setDraft("s1", draft("Hel"))
      assert.include(mounted.container.textContent, "Hel")
      resetRenders()

      for (let more = 1; more <= 10; more++) {
        await fake.setDraft("s1", draft(`Hel${"lo".repeat(more)}`))
      }
      assert.include(mounted.container.textContent, `Hel${"lo".repeat(10)}`)
      assert.strictEqual(rendersOf("AnswerBlock"), 10)
      for (const part of ["RowView", "TurnView", "SessionHeader", "Composer"]) {
        assert.strictEqual(rendersOf(part), 0, part)
      }
    })
  }

  it("keeps what is finished in its node, while it is written, once it lands and after", async () => {
    const fake = makeFakeDaive()
    await writing(fake)
    const mounted = await mountOn(fake, ROOTS.page(new Map()))
    await fake.setDraft("s1", draft("The test fails.\n\nTwo rounds"))
    const first = paragraph(mounted.container, "The test fails.")
    assert.isDefined(first)
    await fake.setDraft("s1", draft("The test fails.\n\nTwo rounds share one clock."))
    // It lands, then calls follow: two alone, a third forms their group.
    const said = "The test fails.\n\nTwo rounds share one clock."
    await fake.addEntries("s1", numbered(122, [new AssistantText({ text: said })]))
    await fake.setDraft("s1", null)
    await fake.addEntries(
      "s1",
      numbered(123, [read("a"), new ToolResult({ id: "a", isError: false, text: "" }), read("b")]),
    )
    const call = mounted.container.querySelector('[data-seq="123"]')
    assert.isNotNull(call)
    await fake.addEntries("s1", numbered(126, [read("c")]))
    assert.include(mounted.container.textContent, "3 tools")
    assert.strictEqual(mounted.container.querySelector('[data-seq="123"]'), call)
    await fake.addEntries(
      "s1",
      numbered(127, [new SessionNotice({ level: "info", text: { literal: "A task ended." } })]),
    )
    assert.strictEqual(mounted.container.querySelector('[data-seq="123"]'), call)
    // The answer ends, another session moves.
    await fake.addEntries(
      "s1",
      numbered(128, [new TurnFinished({ error: null, costUsd: null, durationMs: 1 })]),
    )
    await fake.setSessions([session("s1", 1), session("s2", 1)])
    await fake.setSessions([session("s1", 1), session("s2", 2)])
    assert.strictEqual(paragraph(mounted.container, "The test fails."), first)
  })

  it("listens to no draft behind the Changes tab, and reads it once back", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1", 0, { status: "running", workspace: "api" })])
    await fake.addEntries("s1", [
      ...conversation(2),
      ...numbered(7, [new UserMessage({ text: "Question 3" })]),
    ])
    window.location.hash = "#/sessions/s1"
    const mounted = await mountOn(fake, ROOTS.page(new Map()))
    await fake.setDraft("s1", draft("Hel"))
    assert.include(mounted.container.textContent, "Hel")
    await act(async () => {
      window.location.hash = "#/sessions/s1/changes"
      window.dispatchEvent(new HashChangeEvent("hashchange"))
    })
    await fake.setDraft("s1", draft("Hello"))
    resetRenders()
    for (let more = 1; more <= 5; more++)
      await fake.setDraft("s1", draft(`Hello${"!".repeat(more)}`))
    assert.strictEqual(rendersOf("AnswerBlock"), 0)
    const before = fake.subscriptions("WatchSessionDraft", "s1")
    await act(async () => {
      window.location.hash = "#/sessions/s1"
      window.dispatchEvent(new HashChangeEvent("hashchange"))
    })
    await fake.setDraft("s1", draft("Hello!!!!!"))
    assert.include(mounted.container.textContent, "Hello!!!!!")
    assert.strictEqual(fake.subscriptions("WatchSessionDraft", "s1"), before + 1)
  })

  it("draws no entry behind the Changes tab, and reads them once back", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1", 0, { status: "running", workspace: "api" })])
    await fake.addEntries("s1", conversation(3))
    window.location.hash = "#/sessions/s1"
    const mounted = await mountOn(fake, ROOTS.page(new Map()))
    assert.include(mounted.container.textContent, "Answer 3")
    await act(async () => {
      window.location.hash = "#/sessions/s1/changes"
      window.dispatchEvent(new HashChangeEvent("hashchange"))
    })
    resetRenders()
    for (let more = 0; more < 20; more++) {
      await fake.addEntries(
        "s1",
        numbered(10 + more, [new AssistantText({ text: `Behind ${more + 1}` })]),
      )
    }
    for (const part of ["SessionView", "Conversation", "TurnView", "RowView"]) {
      assert.strictEqual(rendersOf(part), 0, part)
    }
    assert.notInclude(mounted.container.textContent, "Behind 20")
    await act(async () => {
      window.location.hash = "#/sessions/s1"
      window.dispatchEvent(new HashChangeEvent("hashchange"))
    })
    assert.include(mounted.container.textContent, "Behind 20")
  })
})

describe("what stays still", () => {
  it("draws one row again when I open a call", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    await fake.addEntries("s1", [
      ...conversation(3),
      ...numbered(10, [
        new UserMessage({ text: "Read it" }),
        read("a"),
        new ToolResult({ id: "a", isError: false, text: "the file" }),
      ]),
    ])
    const mounted = await mountOn(fake, ROOTS.page(new Map()))
    const line = mounted.container.querySelector<HTMLButtonElement>('[data-seq="11"] button')
    assert.isNotNull(line)
    resetRenders()
    await act(async () => line?.click())
    assert.strictEqual(rendersOf("RowView"), 1)
    assert.strictEqual(rendersOf("TurnView"), 0)
    assert.include(mounted.container.textContent, "the file")
  })

  it("draws no code block again while my command prints", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    await fake.addEntries("s1", [
      ...conversation(2),
      ...numbered(7, [
        new UserMessage({ text: "How do I test it?" }),
        new AssistantText({ text: "Run:\n\n```sh\npnpm test\n```\n\nThen look." }),
      ]),
    ])
    const mounted = await mountOn(fake, ROOTS.page(new Map()))
    const command = {
      run: "r1",
      command: "pnpm test",
      request: null,
      startedAt: 0,
      stdout: "",
      stderr: "",
    }
    await fake.setCommand("s1", command)
    resetRenders()
    for (let chunk = 1; chunk <= 20; chunk++) {
      await fake.setCommand("s1", { ...command, stdout: `line\n`.repeat(chunk) })
    }
    assert.include(mounted.container.textContent, "line")
    for (const part of ["CodeBlock", "RunBlockButton", "AnswerBlock", "RowView", "TurnView"]) {
      assert.strictEqual(rendersOf(part), 0, part)
    }
  })
})

describe("where my hand and the address send me", () => {
  /** Counts the elements brought into view, by their `data-seq`. */
  const watchReveals = () => {
    const shown: Array<string | null> = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this.getAttribute("data-seq") ?? this.id)
    }
    return { shown, restore: () => (Element.prototype.scrollIntoView = original) }
  }
  const frames = () =>
    act(async () => {
      for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 20))
    })

  it("reads ?at= once: the entry comes into view and flashes, the address forgets it", async () => {
    const reveals = watchReveals()
    try {
      const fake = makeFakeDaive()
      await fake.setSessions([session("s1", 0, { status: "running" })])
      await fake.addEntries("s1", conversation(5))
      window.location.hash = "#/sessions/s1?at=5"
      const mounted = await mountOn(fake, ROOTS.page(new Map()))
      await frames()
      assert.deepStrictEqual(reveals.shown, ["5"])
      assert.isTrue(
        mounted.container.querySelector('[data-seq="5"]')?.classList.contains("animate-flash"),
      )
      assert.notInclude(window.location.hash, "at=")
      // An entry that comes after does not bring me back there.
      await fake.addEntries("s1", numbered(16, [new UserMessage({ text: "Question 6" })]))
      await frames()
      assert.deepStrictEqual(reveals.shown, ["5"])
    } finally {
      reveals.restore()
    }
  })

  it("reads ?request= once: its card comes into view and flashes, the address forgets it", async () => {
    const reveals = watchReveals()
    try {
      const fake = makeFakeDaive()
      const request = new PermissionRequest({
        id: "p1",
        tool: "Bash",
        input: { command: "pnpm test" },
        title: null,
        reason: null,
        preview: null,
      })
      await fake.setSessions([session("s1", 0, { status: "waiting", pending: [request] })])
      await fake.addEntries("s1", [
        ...conversation(5),
        ...numbered(16, [
          new UserMessage({ text: "Test it" }),
          new ToolUse({ id: "p1", tool: "Bash", input: { command: "pnpm test" } }),
          new PermissionAsked({ request }),
        ]),
      ])
      window.location.hash = "#/sessions/s1?request=p1"
      const mounted = await mountOn(fake, ROOTS.page(new Map()))
      await frames()
      assert.deepStrictEqual(reveals.shown, ["request-p1"])
      assert.isTrue(
        mounted.container.querySelector("#request-p1")?.classList.contains("animate-flash"),
      )
      assert.notInclude(window.location.hash, "request=")
      // An entry that comes after does not bring me back there.
      await fake.addEntries("s1", numbered(19, [new AssistantText({ text: "While it waits" })]))
      await frames()
      assert.deepStrictEqual(reveals.shown, ["request-p1"])
    } finally {
      reveals.restore()
    }
  })

  it("shows a long answer from its end, and earlier steps on demand", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1")])
    const notices = Array.from(
      { length: 300 },
      (_, index) => new SessionNotice({ level: "info", text: { literal: `Step ${index + 1}` } }),
    )
    await fake.addEntries(
      "s1",
      numbered(1, [new UserMessage({ text: "Migrate the mailer" }), ...notices]),
    )
    window.location.hash = "#/sessions/s1"
    const mounted = await mountOn(fake, ROOTS.page(new Map()))
    assert.include(mounted.container.textContent, "Step 300")
    assert.notInclude(mounted.container.textContent, "Step 180")
    const earlier = [...mounted.container.querySelectorAll("button")].find(
      (button) => button.textContent === "Show 180 earlier steps",
    )
    assert.isDefined(earlier)
    await act(async () => earlier?.click())
    assert.include(mounted.container.textContent, "Step 61")
    assert.include(mounted.container.textContent, "Show 60 earlier steps")
  })

  it("keeps what I stopped, greyed, until my next message", async () => {
    const fake = makeFakeDaive()
    await writing(fake)
    window.location.hash = "#/sessions/s1"
    const mounted = await mountOn(fake, ROOTS.page(new Map()))
    await fake.setDraft("s1", draft("I give each round its own"))
    await fake.setDraft("s1", null)
    await fake.addEntries(
      "s1",
      numbered(122, [
        new TurnFinished({ error: null, costUsd: null, durationMs: 1, stopped: true }),
      ]),
    )
    await act(async () => new Promise((done) => setTimeout(done, 400)))
    assert.include(mounted.container.textContent, "I give each round its own")
    assert.include(mounted.container.textContent, "Stopped here")
    await fake.addEntries("s1", numbered(123, [new UserMessage({ text: "Go on" })]))
    assert.notInclude(mounted.container.textContent, "Stopped here")
    assert.notInclude(mounted.container.textContent, "I give each round its own")
  })
})
