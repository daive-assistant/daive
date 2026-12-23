// @vitest-environment happy-dom
import {
  type ChannelStatus,
  channelId,
  coreCatalogs,
  type DataSourceStatus,
  dataSourceId,
  literal,
  NO_VAULT,
  type VaultState,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import {
  type AppHost,
  DaiveClient,
  HostContext,
  type ShortcutSpec,
  sdkWebCatalogs,
} from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Layer, Queue, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { SlackMessages } from "../src/messages.ts"
import {
  type Feed,
  type FeedMessage,
  LIVE_KEY,
  SLACK_URL,
  type SlackState,
  SOCKET,
  threadIdOf,
} from "../src/shared/index.ts"
import { SlackClient } from "../src/web/data/slack.ts"
import { SlackPage } from "../src/web/pages/SlackPage.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, SlackMessages]) {
  catalogs.register(catalog)
}

const VAULT: VaultState = { ...NO_VAULT, lock: "open", page: "http://127.0.0.1:4000" }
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
}
const NOW = Date.now()
const SOURCE = {
  id: dataSourceId("slack", "live", LIVE_KEY),
  owner: "slack",
  source: "live",
  key: LIVE_KEY,
  state: "ok",
  readAt: NOW,
  nextAt: NOW + 600_000,
  failingSince: null,
  message: null,
  live: true,
} as unknown as DataSourceStatus
const CHANNEL: ChannelStatus = {
  id: channelId("slack", SOCKET),
  owner: "slack",
  label: literal("Live connection"),
  sources: ["live"],
  state: "open",
  since: NOW - 60_000,
  lastSignalAt: null,
  nextAt: null,
  message: null,
}

const tsOf = (n: number) => `${Math.floor(NOW / 1000) - 3_600 + n}.000100`
const idOf = (n: number, channel = "C0BACKEND") => threadIdOf(channel, tsOf(n))
const wrote = (n: number, more: Partial<FeedMessage> = {}): FeedMessage => ({
  id: idOf(n, more.channel),
  channel: "C0BACKEND",
  ts: tsOf(n),
  thread: idOf(n, more.channel),
  reply: false,
  from: "U0LEO",
  as: null,
  mine: false,
  bot: false,
  direct: false,
  forMe: null,
  text: `message ${n}`,
  files: [],
  edited: false,
  ...more,
})
const feedOf = (messages: ReadonlyArray<FeedMessage>, more: Partial<Feed> = {}): Feed => ({
  messages: messages.toReversed(),
  waiting: [],
  gaps: [],
  people: { U0LEO: "Léo Martin", U0ANA: "Ana Diaz", U0ADA: "Ada Lovelace" },
  channels: {
    C0BACKEND: { name: "backend", private: false, shared: false, followed: false },
    C0INCIDENTS: { name: "incidents", private: false, shared: false, followed: true },
  },
  ...more,
})
const NAMED = wrote(2, { from: "U0ANA", forMe: "mentioned", text: "<@U0ADA> you wrote it, right?" })
const WAITING = [{ id: idOf(2), channel: "C0BACKEND", from: "U0ANA", askedTs: tsOf(2) }]

const roots = new Set<Root>()
afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
  window.location.hash = ""
})

const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 5))
  })
const live = <A,>(value: A) => Stream.concat(Stream.make(value), Stream.never)

/** The page, and the way to have Slack say something more. */
const open = async (
  given: {
    readonly slack?: Partial<SlackState>
    readonly vault?: Partial<VaultState>
    readonly feed?: Feed | null
    readonly source?: Partial<DataSourceStatus>
    readonly channel?: Partial<ChannelStatus>
  } = {},
) => {
  const feeds = Effect.runSync(Queue.unbounded<Feed>())
  if (given.feed !== null) Queue.offerUnsafe(feeds, given.feed ?? feedOf([]))
  const core = (tag: string) => {
    if (tag === "WatchVault") return live({ ...VAULT, ...given.vault })
    if (tag === "WatchDataSources") return live([{ ...SOURCE, ...given.source }])
    if (tag === "WatchChannels") return live([{ ...CHANNEL, ...given.channel }])
    return tag.startsWith("Watch") ? Stream.never : Effect.never
  }
  const plugin = (tag: string) => {
    if (tag === "WatchSlack") return live({ ...READY, ...given.slack })
    return tag === "WatchFeed" ? Stream.fromQueue(feeds) : Effect.never
  }
  const shortcuts = new Map<string, ShortcutSpec>()
  const host = {
    composer: {},
    registerShortcut: (spec: ShortcutSpec) => {
      shortcuts.set(spec.id, spec)
      return () => undefined
    },
  } as unknown as AppHost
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
          <HostContext.Provider value={host}>
            <SlackPage />
          </HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return {
    say: async (feed: Feed) => {
      Queue.offerUnsafe(feeds, feed)
      await settle()
    },
    shortcuts,
  }
}

const text = () => document.body.textContent ?? ""
const lines = () =>
  [...document.querySelectorAll<HTMLElement>("[data-line]")].map((one) => one.dataset.line)
const lineOf = (id: string) => document.querySelector<HTMLElement>(`[data-line="${id}"]`)
const named = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, a")].find((one) =>
    one.textContent?.trim().startsWith(name),
  )
const press = async (element: HTMLElement | null | undefined) => {
  if (element === null || element === undefined) throw new Error("not there")
  await act(async () => element.click())
  await settle()
}
const key = async (name: string) => {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    )
  })
  await settle()
}
const scrollTo = async (top: number) => {
  const box = document.querySelector<HTMLElement>("[data-feed-scroll]")
  if (box === null) throw new Error("no feed")
  await act(async () => {
    box.scrollTop = top
    box.dispatchEvent(new Event("scroll"))
  })
}

describe("what happens in Slack, on its page", () => {
  it("shows who wrote what and where, the newest first, and that it is live", async () => {
    await open({
      feed: feedOf(
        [
          wrote(1, { mine: true, from: "U0ADA", text: "Ok for *me*." }),
          NAMED,
          wrote(3, {
            channel: "D0ANA",
            direct: true,
            from: "U0ANA",
            text: "see <https://evil.test|the docs>",
            files: ["plan.pdf"],
          }),
        ],
        { waiting: WAITING },
      ),
    })
    expect(lines()).toEqual([idOf(3, "D0ANA"), idOf(2), idOf(1)])
    expect(text()).toContain("Live")
    expect(lineOf(idOf(1))?.textContent).toContain("Me·#backend")
    expect(lineOf(idOf(1))?.querySelector("strong")?.textContent).toBe("me")
    const mention = lineOf(idOf(2))
    expect(mention?.textContent).toContain("For me")
    expect(mention?.querySelector("[data-me]")?.textContent).toBe("@Ada Lovelace")
    const direct = lineOf(idOf(3, "D0ANA"))
    expect(direct?.textContent).toContain("Only I see this")
    expect(direct?.textContent).toContain("the docs (https://evil.test/)")
    expect(direct?.textContent).toContain("plan.pdf")
    expect(named("plan.pdf")?.getAttribute("href")).toContain("https://acme.slack.com/archives/")
  })

  it("shows what waits for me, until I answer from anywhere", async () => {
    const page = await open({ feed: feedOf([wrote(1), NAMED], { waiting: WAITING }) })
    expect(named("For me")?.textContent).toBe("For me1")
    await press(named("For me"))
    expect(window.location.hash).toContain("show=forMe")
    expect(lines()).toEqual([idOf(2)])
    await page.say(
      feedOf([wrote(1), NAMED, wrote(3, { mine: true, thread: idOf(2), reply: true })]),
    )
    expect(lines()).toEqual([])
    expect(text()).toContain("Nobody waits for me.")
  })

  it("says a thread waits whose words an earlier run had", async () => {
    await open({ feed: feedOf([], { waiting: WAITING }) })
    expect(text()).toContain("Nothing yet. Messages show here as they arrive.")
    await press(named("For me"))
    expect(text()).toContain("Ana Diaz")
    expect(text()).toContain("the words are in Slack")
  })

  it("shows the channels I follow and what I wrote", async () => {
    await open({ feed: feedOf([wrote(1), wrote(2, { channel: "C0INCIDENTS" })]) })
    await press(named("Followed"))
    expect(lines()).toEqual([idOf(2, "C0INCIDENTS")])
    await press(named("Mine"))
    expect(text()).toContain("I wrote nothing since Daive listens.")
  })

  it("does not move while I read further down, and counts what came", async () => {
    const page = await open({ feed: feedOf([wrote(1), wrote(2)]) })
    await scrollTo(300)
    await page.say(feedOf([wrote(1), wrote(2), wrote(3), wrote(4), wrote(5), wrote(6)]))
    expect(lines()).toEqual([idOf(2), idOf(1)])
    await press(named("4 new messages"))
    expect(lines()).toHaveLength(6)
    expect(named("4 new messages")).toBeUndefined()
    await page.say(feedOf([wrote(1), wrote(7)]))
    expect(lines()).toEqual([idOf(7), idOf(1)])
  })

  it("says when Daive was away, between what was heard before and after", async () => {
    const at = (n: number) => Number(tsOf(n)) * 1000
    await open({
      feed: feedOf([wrote(1), wrote(90)], { gaps: [{ from: at(10), to: at(70) }] }),
    })
    const gap = document.querySelector("[data-gap]")
    expect(gap?.textContent).toMatch(
      /^Daive was away from .+ to .+: only the channels I follow were read again$/,
    )
    const places = [...document.querySelectorAll("[data-line], [data-gap]")].map(
      (one) => one.getAttribute("data-line") ?? "gap",
    )
    expect(places).toEqual([idOf(90), "gap", idOf(1)])
  })

  it("goes from one to the next, unfolds and opens in Slack from the keyboard", async () => {
    const thread = idOf(1)
    const page = await open({
      feed: feedOf([wrote(1), wrote(2, { thread, reply: true }), wrote(3)]),
    })
    document.querySelector<HTMLElement>("[data-list-key]")?.focus()
    await key("j")
    expect(document.activeElement?.getAttribute("data-list-key")).toBe(idOf(2))
    await key("Enter")
    const items = () => [...(lineOf(idOf(2))?.querySelectorAll("ol li") ?? [])]
    expect(items().map((one) => one.textContent?.includes("message"))).toEqual([true, true])
    await key("Enter")
    expect(items()).toEqual([])
    const opened: Array<string> = []
    document.addEventListener("click", (event) => {
      const link = (event.target as HTMLElement).closest("a")
      if (link !== null) opened.push(link.href)
      event.preventDefault()
    })
    await act(async () => page.shortcuts.get("slack.open")?.run())
    expect(opened).toHaveLength(1)
    expect(opened[0]).toContain(`thread_ts=${tsOf(1)}`)
    await key("k")
    expect(document.activeElement?.getAttribute("data-list-key")).toBe(idOf(3))
  })

  it("leads me to connect Slack first", async () => {
    await open({ slack: { userToken: false, appToken: false, who: null, scopes: [] } })
    expect(named("Connect Slack")?.getAttribute("href")).toBe("#/p/slack/connect")
    expect(named("For me")).toBeUndefined()
  })

  it("says what keeps Slack from being read, with the way out", async () => {
    await open({ vault: { lock: "locked" } })
    expect(text()).toContain("The vault is locked: Slack is not read.")
    document.body.innerHTML = ""
    await open({ slack: { appToken: false }, channel: { state: "notSetUp" } })
    expect(text()).toContain("Not live: add the app-level token.")
    expect(text()).toContain("Not live · asking every 10 minutes")
    document.body.innerHTML = ""
    await open({ slack: { missing: ["groups:history"] } })
    expect(text()).toContain("The Slack app may not do this: it needs groups:history.")
    expect(named("Show the new manifest")?.getAttribute("href")).toBe("#/p/slack/connect?manifest")
  })

  it("says when the live connection is cut, shared or refused, and keeps what was heard", async () => {
    const feed = feedOf([wrote(1)])
    await open({ feed, channel: { state: "shared" } })
    expect(document.querySelector("[data-tone=waiting]")).not.toBeNull()
    expect(lines()).toHaveLength(1)
    document.body.innerHTML = ""
    const message = SlackMessages.text("channel.lost")
    await open({ feed, channel: { state: "lost", nextAt: NOW + 20_000, message } })
    expect(text()).toContain("The live connection to Slack was cut.")
    expect(lines()).toHaveLength(1)
    document.body.innerHTML = ""
    await open({
      feed,
      source: {
        state: "failing",
        live: false,
        failingSince: NOW,
        message: literal("Slack refused the token."),
      },
      channel: { state: "refused" },
    })
    expect(text()).toContain("Slack refused the token.")
    expect(named("Connection")?.getAttribute("href")).toBe("#/p/slack/connect")
  })

  it("waits for the feed without a word", async () => {
    await open({ feed: null })
    expect(document.querySelector("[aria-busy=true]")).not.toBeNull()
    expect(text()).not.toContain("Nothing yet")
  })
})
