// @vitest-environment happy-dom
import {
  type ChannelStatus,
  coreCatalogs,
  type DataSourceStatus,
  literal,
  Refused,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { DaiveClient, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { SyncWebMessages } from "../messages.ts"
import { ConnectionRow } from "./ConnectionRow.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  SyncWebMessages,
]) {
  catalogs.register(catalog)
}

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ""
})

const MINUTE = 60_000

const source = (more: Partial<DataSourceStatus> = {}): DataSourceStatus => ({
  id: "chat.messages:all",
  owner: "chat",
  source: "messages",
  key: "all",
  label: literal("Messages"),
  state: "ok",
  readAt: Date.now() - 1_000,
  failingSince: null,
  message: null,
  nextAt: Date.now() - 1_000 + MINUTE,
  rows: 1,
  live: false,
  ...more,
})

/** Draws the row on a server that keeps what it was asked, refusing it when `refuses`. */
const mount = async (refuses = false) => {
  const asked: Array<readonly [string, unknown]> = []
  const client = (tag: string, payload: unknown) => {
    asked.push([tag, payload])
    return refuses ? Effect.fail(new Refused({ message: literal("No.") })) : Effect.void
  }
  const container = document.body.appendChild(document.createElement("div"))
  const made = createRoot(container)
  root = made
  const draw = async (
    more: Partial<ChannelStatus>,
    sources: ReadonlyArray<DataSourceStatus> = [source()],
  ) => {
    const channel: ChannelStatus = {
      id: "chat.socket",
      owner: "chat",
      label: literal("Connection"),
      sources: ["messages"],
      state: "open",
      since: Date.now(),
      lastSignalAt: null,
      nextAt: null,
      message: null,
      ...more,
    }
    await act(async () =>
      made.render(
        <RegistryProvider
          initialValues={
            [
              [
                DaiveClient.runtime.layer,
                Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
              ],
            ] as never
          }
        >
          <I18nProvider language="en" registry={catalogs}>
            <ul>
              <ConnectionRow channel={channel} service="Chat" sources={sources} />
            </ul>
          </I18nProvider>
        </RegistryProvider>,
      ),
    )
    return container.textContent ?? ""
  }
  return { asked, container, draw }
}

describe("a plugin's connection, in Settings › Data sources", () => {
  it("says each state in words, the same to a screen reader", async () => {
    const { container, draw } = await mount()
    for (const [more, words] of [
      [{ state: "connecting" }, "Connecting"],
      [{ state: "open" }, "no signal yet"],
      [{ state: "open", lastSignalAt: Date.now() }, "last signal just now"],
      [{ state: "shared" }, "Live, but shared"],
      [{ state: "lost", nextAt: Date.now() + 40_000 }, "next try in"],
      [{ state: "refused" }, "Chat refused the connection."],
      [{ state: "limited", nextAt: Date.now() + 10 * MINUTE }, "Rate limited"],
      [{ state: "notSetUp" }, "Not set up: Daive asks every minute."],
    ] as const) {
      expect(await draw(more)).toContain(words)
      expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain(words)
    }
  })

  it("says why it is not open, and leads to its settings when they are what it lacks", async () => {
    const { container, draw } = await mount()
    const message = literal("The token was revoked.")
    expect(await draw({ state: "refused", message })).toContain("The token was revoked.")
    expect(container.querySelector("a")?.getAttribute("href")).toBe("#/settings/plugins/chat")
    // A token that was never given is no error: nothing more to say.
    expect(await draw({ state: "notSetUp", message })).not.toContain("revoked")
    expect(container.querySelector("a")).not.toBeNull()
    await draw({ state: "lost", message })
    expect(container.querySelector("a")).toBeNull()
  })

  it("keeps the pace it said while its source is being read", async () => {
    const { draw } = await mount()
    await draw({ state: "notSetUp" })
    expect(
      await draw({ state: "notSetUp" }, [source({ state: "reading", nextAt: null })]),
    ).toContain("Daive asks every minute.")
    // It reads nothing any more.
    expect(await draw({ state: "notSetUp" }, [])).not.toContain("asks every")
  })

  it("reconnects when I ask, and says when it could not", async () => {
    const press = async (container: HTMLElement) => {
      const button = [...container.querySelectorAll("button")].find((one) =>
        one.textContent?.includes("Reconnect"),
      )
      await act(async () => {
        button?.click()
        await new Promise((done) => setTimeout(done, 0))
      })
    }
    const well = await mount()
    await well.draw({ state: "lost" })
    await press(well.container)
    expect(well.asked).toEqual([["ReconnectChannel", { id: "chat.socket" }]])
    expect(well.container.querySelector('[role="alert"]')).toBeNull()
    await act(async () => root?.unmount())

    const refused = await mount(true)
    await refused.draw({ state: "lost" })
    await press(refused.container)
    expect(refused.container.querySelector('[role="alert"]')?.textContent).toContain(
      "could not be opened again",
    )
  })
})
