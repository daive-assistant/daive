// @vitest-environment happy-dom
import {
  AssistantText,
  Session,
  SessionEntry,
  type SessionEvent,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { SessionConversation } from "./components/SessionConversation.tsx"
import SessionPage from "./pages/SessionPage.tsx"
import { Counted, cleanup, makeFakeDaive, mountOn, type Renders } from "./redrawsHarness.tsx"

const session = (id: string, updatedAt = 0) =>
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
    workspace: null,
    worktree: null,
    result: null,
    readOutside: false,
    createdAt: 0,
    updatedAt,
    started: true,
    live: false,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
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
  return events.map((event, index) => new SessionEntry({ seq: index + 1, at: index, event }))
}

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

  it("keeps a finished paragraph's node while entries arrive and another session moves", async () => {
    const fake = makeFakeDaive()
    const renders: Renders = new Map()
    await fake.setSessions([session("s1"), session("s2")])
    await fake.addEntries("s1", conversation(3))
    const mounted = await mountOn(fake, ROOTS.page(renders))
    const first = [...mounted.container.querySelectorAll("p")].find(
      (one) => one.textContent === "Answer 1",
    )
    assert.isDefined(first)
    await fake.addEntries("s1", conversation(4).slice(9))
    await fake.setSessions([session("s1"), session("s2", 1)])
    assert.include(mounted.container.textContent, "Answer 4")
    const again = [...mounted.container.querySelectorAll("p")].find(
      (one) => one.textContent === "Answer 1",
    )
    assert.strictEqual(again, first)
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
