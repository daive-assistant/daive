// @vitest-environment happy-dom
import { connectionLostAtom } from "@daive/sdk/web"
import { RegistryProvider, useAtomSet } from "@effect/atom-react"
import { afterEach, assert, beforeEach, describe, it } from "@effect/vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { vi } from "vitest"
import { App } from "../App.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** What the server answers to the page's token: 204 lets it in, 401 refuses it. */
let status = 204
let root: Root | null = null
let reload: ReturnType<typeof vi.spyOn>

/** All that calls the server, in the place of the real one: its button loses the connection. */
vi.mock("../providers/Providers.tsx", () => ({
  Providers: () => {
    const setLost = useAtomSet(connectionLostAtom)
    return <button type="button" data-app onClick={() => setLost(true)} />
  },
}))
vi.mock("./Shell.tsx", () => ({ Shell: () => null }))

const open = async () => {
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <RegistryProvider>
        <App />
      </RegistryProvider>,
    ),
  )
  return {
    app: () => container.querySelector<HTMLButtonElement>("[data-app]"),
    locked: () => container.textContent?.includes("Open Daive from its link") ?? false,
  }
}

/** Another tab of this origin kept the token of a new link. */
const newLink = () =>
  act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key: "daive.access" }))
  })

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.setItem("daive.access", "a-token")
  vi.stubGlobal("fetch", async () => new Response(null, { status }))
  reload = vi.spyOn(window.location, "reload").mockImplementation(() => {})
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ""
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe("the gate of the app", () => {
  it("starts the page again when a new run refuses the app it shows, which closes its sockets", async () => {
    status = 204
    const page = await open()
    assert.isNotNull(page.app())
    status = 401
    await act(async () => page.app()?.click())
    await act(async () => vi.advanceTimersByTimeAsync(5000))
    assert.strictEqual(reload.mock.calls.length, 1)
  })

  it("locks a page refused as it opens, with nothing that calls the server, nor asks again", async () => {
    status = 401
    const page = await open()
    assert.isTrue(page.locked())
    assert.isNull(page.app())
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    assert.strictEqual(reload.mock.calls.length, 0)
  })

  it("starts a locked page again once the new link is opened", async () => {
    status = 401
    const page = await open()
    status = 204
    await newLink()
    assert.isTrue(page.locked())
    assert.strictEqual(reload.mock.calls.length, 1)
  })

  it("keeps the app shown while the server does not answer", async () => {
    status = 204
    const page = await open()
    status = 502
    await act(async () => page.app()?.click())
    await act(async () => vi.advanceTimersByTimeAsync(5000))
    assert.isNotNull(page.app())
    assert.strictEqual(reload.mock.calls.length, 0)
  })
})
