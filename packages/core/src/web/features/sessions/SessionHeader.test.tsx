// @vitest-environment happy-dom
import {
  AssistantText,
  ME_GRANT,
  Session,
  SessionEntry,
  type SessionEvent,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { OPEN_SIDES_KEY, OVERVIEW_SIDE, parseOpenSides } from "./model/sideModel.ts"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const session = () =>
  new Session({
    id: "s1",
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
    costUsd: 1.84,
    lastWords: null,
    lastTool: null,
    context: {
      model: "claude-opus",
      inputTokens: 100_000,
      cacheReadTokens: 24_000,
      cacheCreationTokens: 0,
      outputTokens: 0,
      windowTokens: 200_000,
    },
    receipt: null,
  })

const numbered = (events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: index, event }))

/** One turn where Claude edits `src/webhooks.ts` twice. */
const edits = numbered([
  new UserMessage({ text: "Sign the webhooks" }),
  new ToolUse({
    id: "e1",
    tool: "Edit",
    input: { file_path: "/work/api/src/webhooks.ts", old_string: "a", new_string: "b" },
  }),
  new ToolResult({ id: "e1", isError: false, text: "ok" }),
  new ToolUse({
    id: "e2",
    tool: "Edit",
    input: { file_path: "/work/api/src/webhooks.ts", old_string: "b", new_string: "c" },
  }),
  new ToolResult({ id: "e2", isError: false, text: "ok" }),
  new AssistantText({ text: "The body is signed." }),
  new TurnFinished({ error: null, costUsd: 1.84, durationMs: 4_000 }),
])

const click = (element: Element | null) =>
  act(async () => {
    assert.isNotNull(element)
    ;(element as HTMLElement).click()
  })

afterEach(async () => {
  await cleanup()
  localStorage.clear()
})

describe("the session's header", () => {
  it("holds the title, the status, the options, the context, the cost and the turns", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session()])
    await fake.addEntries("s1", edits)
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const header = mounted.container.querySelector('[data-testid="session-header"]')
    assert.isNotNull(header)
    const text = header?.textContent ?? ""
    assert.include(text, "Sign the outgoing webhooks")
    assert.include(text, "Opus · High · Ask me")
    assert.include(text, "Context 62%")
    assert.include(text, "$1.84")
    assert.include(text, "Turns")
    assert.isNotNull(header?.querySelector('a[href$="/sessions"]'))
    // The Activity panel is gone: nothing beside the conversation until I open a side.
    assert.isNull(mounted.container.querySelector('[data-testid="session-side"]'))
  })

  it("opens the overview beside the conversation, with the files Claude edited, and keeps it", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session()])
    await fake.addEntries("s1", edits)
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    await click(mounted.container.querySelector('[data-testid="session-overview-toggle"]'))
    await settle()
    const side = mounted.container.querySelector('[data-testid="session-side"]')
    assert.strictEqual(side?.getAttribute("data-side"), OVERVIEW_SIDE)
    const files = side?.querySelector('[data-testid="overview-files"]')
    assert.include(files?.textContent ?? "", "src/webhooks.ts")
    assert.include(files?.textContent ?? "", "2 edits")
    assert.include(side?.textContent ?? "", "Estimated cost")
    assert.include(side?.textContent ?? "", "/work/api")
    assert.strictEqual(parseOpenSides(localStorage.getItem(OPEN_SIDES_KEY)).s1, OVERVIEW_SIDE)

    const close = [...(side?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === "Close the overview",
    )
    await click(close ?? null)
    await settle()
    assert.isNull(mounted.container.querySelector('[data-testid="session-side"]'))
    assert.isUndefined(parseOpenSides(localStorage.getItem(OPEN_SIDES_KEY)).s1)
  })
})
