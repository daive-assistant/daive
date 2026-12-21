// @vitest-environment happy-dom
import {
  ME_GRANT,
  PermissionRequest,
  Session,
  SessionsMessages,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import { act } from "react"
import { SessionRequest } from "./components/SessionRequest.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const ask = (id: string, tool: string, input: unknown) =>
  new PermissionRequest({ id, tool, input, title: null, reason: null, preview: null })

const simple = ask("p1", "Bash", { command: "pnpm test --filter api" })
const edit = ask("p2", "Edit", { file_path: "src/a.ts", old_string: "a", new_string: "b" })

const session = (pending: ReadonlyArray<PermissionRequest>) =>
  new Session({
    id: "s1",
    title: "pairing-notes",
    cwd: "/work/api",
    status: "waiting",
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
    pending,
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
  })

const buttons = (container: HTMLElement) =>
  [...container.querySelectorAll("button")].map((button) => button.textContent ?? "")

const press = (container: HTMLElement, label: string) =>
  act(async () => {
    const button = [...container.querySelectorAll("button")].find(
      (one) => one.textContent === label,
    )
    assert.isDefined(button, `${label} is drawn`)
    button?.click()
  })

afterEach(cleanup)

describe("a request answered from a tile", () => {
  it("shows Allow and Deny on one line for a simple request, never Always allow", async () => {
    const fake = makeFakeDaive()
    fake.answer("AnswerPermission", () => undefined)
    const asked = new PermissionRequest({ ...simple, grants: ["Bash(pnpm test:*)"] })
    const mounted = await mountOn(
      fake,
      <SessionRequest session={session([asked])} request="p1" size="compact" />,
    )
    assert.deepStrictEqual(buttons(mounted.container), ["Allow", "Deny"])
    assert.include(mounted.container.textContent ?? "", "pnpm test --filter api")

    await press(mounted.container, "Allow")
    await settle()
    const calls = fake.calls("AnswerPermission") as ReadonlyArray<{
      readonly id: string
      readonly requestId: string
      readonly decision: { readonly _tag: string }
    }>
    assert.deepStrictEqual(
      calls.map((call) => [call.id, call.requestId, call.decision._tag]),
      [["s1", "p1", "Allow"]],
    )
    assert.include(mounted.container.textContent ?? "", "Allowed")
  })

  it("offers Read and answer for what one line cannot show, and calls onRead", async () => {
    const fake = makeFakeDaive()
    let read = 0
    const mounted = await mountOn(
      fake,
      <SessionRequest
        session={session([edit])}
        request="p2"
        size="compact"
        onRead={() => {
          read += 1
        }}
      />,
    )
    assert.deepStrictEqual(buttons(mounted.container), ["Read and answer"])
    await press(mounted.container, "Read and answer")
    assert.strictEqual(read, 1)
    assert.deepStrictEqual(fake.calls("AnswerPermission"), [], "nothing is answered")
  })

  it("draws the whole card as the page does when full", async () => {
    const fake = makeFakeDaive()
    const asked = new PermissionRequest({ ...simple, grants: ["Bash(pnpm test:*)"] })
    await fake.setSessions([session([asked])])
    const mounted = await mountOn(
      fake,
      <SessionRequest session={session([asked])} request="p1" size="full" />,
    )
    assert.isNotNull(mounted.container.querySelector("#request-p1"))
    assert.include(buttons(mounted.container), "Always allow")
  })

  it("says Answered elsewhere when the server no longer asks it", async () => {
    const fake = makeFakeDaive()
    fake.answer("AnswerPermission", () => {
      throw { message: SessionsMessages.text("notAsked") }
    })
    const mounted = await mountOn(
      fake,
      <SessionRequest session={session([simple])} request="p1" size="compact" />,
    )
    await press(mounted.container, "Allow")
    await settle()
    assert.include(mounted.container.textContent ?? "", "Answered elsewhere")
    assert.deepStrictEqual(buttons(mounted.container), [])
  })

  it("says Answered elsewhere when the request leaves, and slips no new one under my finger", async () => {
    const fake = makeFakeDaive()
    const mounted = await mountOn(
      fake,
      <SessionRequest session={session([simple])} request="p1" size="compact" />,
    )
    const next = ask("p3", "Bash", { command: "rm -rf build" })
    await mounted.show(<SessionRequest session={session([next])} request="p3" size="compact" />)
    assert.include(mounted.container.textContent ?? "", "Answered elsewhere")
    assert.notInclude(mounted.container.textContent ?? "", "rm -rf build")
    assert.deepStrictEqual(buttons(mounted.container), [])
  })

  it("shows the next request once Answered elsewhere has had its 4 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true })
    try {
      const fake = makeFakeDaive()
      const mounted = await mountOn(
        fake,
        <SessionRequest session={session([simple])} request="p1" size="compact" />,
      )
      const next = ask("p3", "Bash", { command: "rm -rf build" })
      await mounted.show(<SessionRequest session={session([next])} request="p3" size="compact" />)
      assert.include(mounted.container.textContent ?? "", "Answered elsewhere")
      await act(async () => vi.advanceTimersByTime(3_900))
      assert.include(mounted.container.textContent ?? "", "Answered elsewhere")
      await act(async () => vi.advanceTimersByTime(200))
      await settle()
      assert.include(mounted.container.textContent ?? "", "rm -rf build")
      assert.deepStrictEqual(buttons(mounted.container), ["Allow", "Deny"])
    } finally {
      vi.useRealTimers()
    }
  })
})
