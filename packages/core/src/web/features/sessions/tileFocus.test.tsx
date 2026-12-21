// @vitest-environment happy-dom
import {
  ME_GRANT,
  PermissionAsked,
  PermissionRequest,
  Session,
  SessionEntry,
  type SessionEvent,
  ToolUse,
  UserMessage,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { SessionTile } from "./components/SessionTile.tsx"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const request = new PermissionRequest({
  id: "p1",
  tool: "Bash",
  input: { command: "pnpm test --filter api" },
  title: null,
  reason: null,
  preview: null,
})

const session = (patch: Partial<Session> = {}) =>
  new Session({
    id: "s1",
    title: "Fix the flaky checkout test",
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
    ...patch,
  })

const numbered = (events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: index, event }))

const working = numbered([new UserMessage({ text: "Fix the checkout test" })])

const asking = numbered([
  new UserMessage({ text: "Fix the checkout test" }),
  new ToolUse({ id: "p1", tool: "Bash", input: { command: "pnpm test --filter api" } }),
  new PermissionAsked({ request }),
])

/** Escape pressed in `element`, as the keyboard sends it. */
const escape = (element: Element | null) =>
  act(async () => {
    assert.isNotNull(element)
    ;(element as HTMLElement).focus()
    element?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    )
  })

afterEach(cleanup)

describe("a session tile a surface opens", () => {
  it("puts the cursor in its field when asked for the composer", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session()])
    await fake.addEntries("s1", working)
    const mounted = await mountOn(fake, <SessionTile session="s1" actions={null} />)
    const field = mounted.container.querySelector("textarea")
    assert.isNotNull(field)
    assert.notStrictEqual(document.activeElement, field, "without `focus`, it takes nothing")

    await mounted.show(<SessionTile session="s1" actions={null} focus="composer" />)
    assert.strictEqual(document.activeElement, mounted.container.querySelector("textarea"))
  })

  it("puts the focus on the card of what the session asks when asked for the request", async () => {
    const edit = new PermissionRequest({
      id: "p1",
      tool: "Edit",
      input: { file_path: "src/checkout.ts", old_string: "a", new_string: "b" },
      title: null,
      reason: null,
      preview: null,
    })
    const fake = makeFakeDaive()
    await fake.setSessions([session({ status: "waiting", pending: [edit] })])
    await fake.addEntries(
      "s1",
      numbered([
        new UserMessage({ text: "Fix the checkout test" }),
        new ToolUse({ id: "p1", tool: "Edit", input: edit.input }),
        new PermissionAsked({ request: edit }),
      ]),
    )
    const mounted = await mountOn(
      fake,
      <SessionTile session="s1" actions={null} focus="request" />,
    )
    await settle()
    const card = mounted.container.querySelector("#request-p1")
    assert.isNotNull(card, "the request's card is drawn in the tile")
    assert.strictEqual(document.activeElement, card, "an edit is read on its card")
  })

  it("puts the focus on the real Allow of a simple request", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session({ status: "waiting", pending: [request] })])
    await fake.addEntries("s1", asking)
    const mounted = await mountOn(
      fake,
      <SessionTile session="s1" actions={null} focus="request" />,
    )
    await settle()
    const allow = mounted.container.querySelector("#request-p1 [data-request-allow]")
    assert.isNotNull(allow, "the card's Allow is drawn")
    assert.strictEqual(document.activeElement, allow)
    assert.strictEqual(allow?.textContent, "Allow")
  })

  it("takes the focus once: the session moving does not take it back", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session()])
    await fake.addEntries("s1", working)
    const mounted = await mountOn(
      fake,
      <>
        <SessionTile session="s1" actions={null} focus="composer" />
        <button type="button" data-testid="elsewhere">
          Elsewhere
        </button>
      </>,
    )
    assert.strictEqual(document.activeElement, mounted.container.querySelector("textarea"))
    const elsewhere = mounted.container.querySelector<HTMLElement>('[data-testid="elsewhere"]')
    await act(async () => elsewhere?.focus())
    await fake.setSessions([session({ title: "Fix the flaky checkout test, again" })])
    await settle()
    assert.strictEqual(document.activeElement, elsewhere)
  })

  it("gives Escape in its field back to the surface, and stops nothing", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session()])
    await fake.addEntries("s1", working)
    fake.answer("InterruptSession", () => undefined)
    let escaped = 0
    const mounted = await mountOn(
      fake,
      <SessionTile
        session="s1"
        actions={null}
        onEscape={() => {
          escaped += 1
        }}
      />,
    )
    const field = mounted.container.querySelector("textarea")
    await escape(field)
    await settle()
    assert.strictEqual(escaped, 1)
    assert.notStrictEqual(document.activeElement, field, "the field is left")
    assert.deepStrictEqual(fake.calls("InterruptSession"), [], "the turn goes on")
    // Stop is still there.
    const stop = [...mounted.container.querySelectorAll("button")].find(
      (button) => button.getAttribute("aria-label") === "Stop",
    )
    assert.isDefined(stop)
  })

  it("still stops the turn on Escape on the session's page", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session()])
    await fake.addEntries("s1", working)
    fake.answer("InterruptSession", () => undefined)
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    await escape(mounted.container.querySelector("textarea"))
    await settle()
    assert.deepStrictEqual(fake.calls("InterruptSession"), [{ id: "s1" }])
  })
})
