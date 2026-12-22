// @vitest-environment happy-dom
import { Effect } from "effect"
import { Socket } from "effect/socket"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ACCESS_TOKEN_PROTOCOL_PREFIX } from "../contracts/index.ts"
import { accessProtocols, adoptAccessLink, onAccessChange } from "./access.ts"
import { layerAccessWebSocket } from "./client.ts"

const TOKEN = "kH3v0B9rT8pQ2wXy5zA1cD4eF6gH7iJ8kL9mN0oP1qR"

/** Sets the hash as the browser does when only it changes, and waits for its `hashchange`. */
const openHash = async (hash: string) => {
  const changed = new Promise<void>((done) =>
    window.addEventListener("hashchange", () => done(), { once: true }),
  )
  window.location.hash = hash
  await changed
}

const held = () => accessProtocols().find((one) => one.startsWith(ACCESS_TOKEN_PROTOCOL_PREFIX))

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, "", "/#/")
})

afterEach(() => {
  localStorage.clear()
})

describe("the access link", () => {
  it("is adopted at the start: the token kept, the address left on the home route", () => {
    window.history.replaceState(null, "", `/#access=${TOKEN}`)
    expect(adoptAccessLink()).toBe(true)
    expect(held()).toBe(`${ACCESS_TOKEN_PROTOCOL_PREFIX}${TOKEN}`)
    expect(window.location.hash).toBe("#/")
    expect(adoptAccessLink()).toBe(false)
  })

  it("is adopted when it is opened in a tab already on the app, where only the hash changes", async () => {
    await openHash("#/sessions")
    let changes = 0
    const routes: Array<string> = []
    const route = () => routes.push(window.location.hash)
    // A router reads the route on each `hashchange`: here it hears the link before the page does.
    window.addEventListener("hashchange", route)
    const stop = onAccessChange(() => changes++)
    try {
      await openHash(`#access=${TOKEN}`)
      expect(changes).toBe(1)
      expect(held()).toBe(`${ACCESS_TOKEN_PROTOCOL_PREFIX}${TOKEN}`)
      // The token shows nowhere, and the route last read is the home, never `access=…`.
      expect(window.location.hash).toBe("#/")
      expect(routes.at(-1)).toBe("#/")
      // Another route is no link.
      await openHash("#/plugins")
      expect(changes).toBe(1)
    } finally {
      stop()
      window.removeEventListener("hashchange", route)
    }
  })

  it("is no longer watched once the page stops listening", async () => {
    let changes = 0
    onAccessChange(() => changes++)()
    await openHash(`#access=${TOKEN}`)
    expect(changes).toBe(0)
    expect(held()).toBeUndefined()
  })

  it("is what the next connection offers, of a client already made", async () => {
    const offered: Array<ReadonlyArray<string>> = []
    vi.stubGlobal(
      "WebSocket",
      class {
        constructor(_url: string, protocols: ReadonlyArray<string>) {
          offered.push(protocols)
        }
      },
    )
    try {
      const open = await Effect.runPromise(
        Effect.provide(Effect.service(Socket.WebSocketConstructor), layerAccessWebSocket),
      )
      open("ws://127.0.0.1/rpc")
      window.history.replaceState(null, "", `/#access=${TOKEN}`)
      adoptAccessLink()
      open("ws://127.0.0.1/rpc")
      expect(offered[0]).not.toContain(`${ACCESS_TOKEN_PROTOCOL_PREFIX}${TOKEN}`)
      expect(offered[1]).toContain(`${ACCESS_TOKEN_PROTOCOL_PREFIX}${TOKEN}`)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
