// @vitest-environment happy-dom
import {
  type ChannelStatus,
  coreCatalogs,
  type DataSourceStatus,
  literal,
  NO_VAULT,
  type VaultState,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { DaiveClient, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { SlackMessages } from "../src/messages.ts"
import { SLACK_URL, type SlackState } from "../src/shared/index.ts"
import { SlackClient } from "../src/web/data/slack.ts"
import { ConnectPage } from "../src/web/pages/ConnectPage.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, SlackMessages]) {
  catalogs.register(catalog)
}

const secret = (name: string) => ({
  owner: "slack",
  name,
  from: null,
  destinations: [],
  claude: false,
  ask: false,
  updatedAt: 1,
  problem: null,
})
const OPEN: VaultState = {
  ...NO_VAULT,
  lock: "open",
  page: "http://127.0.0.1:4000",
  secrets: [secret("userToken"), secret("appToken")],
}
const READY: SlackState = {
  url: SLACK_URL,
  userToken: true,
  appToken: true,
  who: {
    space: { id: "T0ACME", name: "Acme", url: "https://acme.slack.com/" },
    me: { id: "U0ADA", name: "ada" },
  },
  scopes: ["channels:read", "channels:history", "users:read"],
  missing: [],
  writes: true,
}
const NEW: SlackState = { ...READY, userToken: false, appToken: false, who: null, scopes: [] }

const SOURCE: DataSourceStatus = {
  id: "slack.live:all",
  owner: "slack",
  source: "live",
  key: "all",
  label: literal("The channels I am in"),
  state: "failing",
  readAt: 1,
  failingSince: 2,
  message: literal("Slack refused the token."),
  nextAt: 3,
  rows: 0,
  live: false,
}
const SOCKET_REFUSED: ChannelStatus = {
  id: "slack.socket",
  owner: "slack",
  label: literal("Live connection"),
  sources: ["live"],
  state: "refused",
  since: 1,
  lastSignalAt: null,
  nextAt: null,
  message: literal("Slack refused the app-level token."),
}

const roots = new Set<Root>()
afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 5))
  })
const live = <A,>(value: A) => Stream.concat(Stream.make(value), Stream.never)

const open = async (
  state: SlackState,
  vault: VaultState = OPEN,
  around: { readonly source?: DataSourceStatus; readonly channel?: ChannelStatus } = {},
) => {
  const core = (tag: string) => {
    if (tag === "WatchVault") return live(vault)
    if (tag === "WatchDataSources" && around.source !== undefined) return live([around.source])
    if (tag === "WatchChannels" && around.channel !== undefined) return live([around.channel])
    if (tag !== "CheckPluginSettings") return tag.startsWith("Watch") ? Stream.never : Effect.never
    return Effect.succeed({
      ok: true,
      summary: literal("Connected to Acme as ada."),
      facts: [],
      checkedAt: 1,
    })
  }
  const plugin = (tag: string) => (tag === "WatchSlack" ? live(state) : Effect.never)
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={[
          [DaiveClient.runtime.layer as never, Layer.succeed(DaiveClient, core as never)],
          [SlackClient.runtime.layer as never, Layer.succeed(SlackClient, plugin as never)],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <ConnectPage />
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
}

const text = () => document.body.textContent ?? ""
const named = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, a")].find((one) =>
    one.textContent?.trim().startsWith(name),
  )
const press = async (element: HTMLElement | null | undefined) => {
  if (element === null || element === undefined) throw new Error("not there")
  await act(async () => element.click())
  await settle()
}
/** The scopes of the manifest that the button opens Slack with. */
const scopes = (): ReadonlyArray<string> => {
  const href = named("Create my Slack app")?.getAttribute("href") ?? ""
  return JSON.parse(new URL(href).searchParams.get("manifest_json") ?? "").oauth_config.scopes.user
}
const box = (label: string) =>
  [...document.querySelectorAll("label")].find((one) => one.textContent === label)?.control as
    | HTMLElement
    | undefined

describe("the page that connects Slack", () => {
  it("composes the manifest from the boxes, direct messages and replies unticked", async () => {
    await open(NEW, { ...OPEN, secrets: [] })
    expect(scopes()).toContain("groups:history")
    expect(scopes()).not.toContain("im:history")
    expect(scopes()).not.toContain("chat:write")
    await press(box("Direct messages"))
    await press(box("Post replies as me"))
    await press(box("Private channels I am in"))
    expect(scopes()).toEqual(
      expect.arrayContaining(["im:history", "mpim:history", "chat:write", "channels:history"]),
    )
    expect(scopes()).not.toContain("groups:history")
  })

  it("sends me to the vault for each token, and has no field to type one", async () => {
    await open(NEW, { ...OPEN, secrets: [] })
    expect(document.querySelectorAll("input:not([type=checkbox]), textarea")).toHaveLength(0)
    const links = [...document.querySelectorAll("a")]
      .map((one) => new URL(one.href))
      .filter((one) => one.origin === OPEN.page)
    expect(links.map((one) => one.searchParams.get("name"))).toEqual(["userToken", "appToken"])
    expect(links.every((one) => one.searchParams.get("to") === SLACK_URL)).toBe(true)
    expect(named("Test connection")?.getAttribute("aria-disabled")).toBe("true")
  })

  it("says the vault is locked, and that the address waits for me", async () => {
    await open(READY, { ...OPEN, lock: "locked", secrets: [] })
    expect(text()).toContain("The vault is locked: Slack is not read.")
    document.body.innerHTML = ""
    await open(READY, {
      ...OPEN,
      pending: [{ owner: "slack", name: "userToken", origin: "https://slack.com" }],
    })
    expect(text()).toContain("Accept slack.com for this token in the vault.")
  })

  it("names the scope that is missing, and shows the manifest that has it", async () => {
    await open({ ...READY, scopes: [...READY.scopes, "groups:read"], missing: ["groups:history"] })
    expect(text()).toContain("The Slack app may not do this: it needs groups:history.")
    await press(named("Show the new manifest"))
    expect(document.querySelector("[data-state=open] pre")?.textContent).toContain("groups:history")
  })

  it("says it is not live without the app-level token", async () => {
    await open({ ...READY, appToken: false })
    expect(text()).toContain("Not live: add the app-level token.")
  })

  it("does not say it is connected while Slack refuses a token", async () => {
    for (const [around, why] of [
      [{ source: SOURCE }, "Slack refused the token."],
      [{ channel: SOCKET_REFUSED }, "Slack refused the app-level token."],
    ] as const) {
      await open(READY, OPEN, around)
      expect(text()).toContain(why)
      expect(text()).not.toContain("Connected to Acme")
      // The way out is this very page: no button leads to it.
      expect(document.querySelector('a[href$="/p/slack/connect"]')).toBeNull()
      document.body.innerHTML = ""
    }
    // One that reads again, or is live, says nothing against it.
    await open(READY, OPEN, { source: { ...SOURCE, state: "ok", message: null } })
    expect(text()).toContain("Connected to Acme as ada.")
  })

  it("names the workspace and me, and tests the connection", async () => {
    await open(READY)
    expect(text()).toContain("Connected to Acme as ada.")
    await press(named("Test connection"))
    expect(text().split("Connected to Acme as ada.")).toHaveLength(3)
  })
})
