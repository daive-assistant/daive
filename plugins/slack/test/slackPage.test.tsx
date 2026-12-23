// @vitest-environment happy-dom
import {
  type ChannelStatus,
  channelId,
  coreCatalogs,
  type DataSourceStatus,
  dataSourceId,
  literal,
  NO_VAULT,
  Refused,
  type RunSummary,
  type VaultState,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import {
  type AppHost,
  DaiveClient,
  HostContext,
  type LaunchInput,
  type ShortcutSpec,
  sdkWebCatalogs,
} from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Deferred, Effect, Layer, Queue, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { SlackMessages } from "../src/messages.ts"
import {
  type Feed,
  type FeedMessage,
  LIVE_KEY,
  MESSAGES_MAX,
  SLACK_URL,
  type SlackState,
  SOCKET,
  threadIdOf,
  type WatchesView,
} from "../src/shared/index.ts"
import { SlackClient } from "../src/web/data/slack.ts"
import { SlackPage } from "../src/web/pages/SlackPage.tsx"
import { REPLY, ruleOf, runOf, watching } from "./following.ts"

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
  writes: true,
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
    readonly watches?: WatchesView
    readonly runs?: ReadonlyArray<RunSummary>
    /** How a reply ends; at once and well when left out. */
    readonly sending?: Effect.Effect<void, Refused>
  } = {},
) => {
  const feeds = Effect.runSync(Queue.unbounded<Feed>())
  if (given.feed !== null) Queue.offerUnsafe(feeds, given.feed ?? feedOf([]))
  const watches = Effect.runSync(Queue.unbounded<WatchesView>())
  Queue.offerUnsafe(watches, given.watches ?? { watches: [], unreadable: [] })
  const core = (tag: string) => {
    if (tag === "WatchAutomations") return live({ rules: [ruleOf()], firings: [] })
    if (tag === "WatchRuns") return live(given.runs ?? [])
    if (tag === "WatchVault") return live({ ...VAULT, ...given.vault })
    if (tag === "WatchDataSources") return live([{ ...SOURCE, ...given.source }])
    if (tag === "WatchChannels") return live([{ ...CHANNEL, ...given.channel }])
    return tag.startsWith("Watch") ? Stream.never : Effect.never
  }
  const links: Array<string> = []
  const launched: Array<LaunchInput> = []
  const sent: Array<unknown> = []
  const plugin = (tag: string, payload: { readonly link: string }) => {
    if (tag === "SendReply") {
      sent.push(payload)
      return given.sending ?? Effect.void
    }
    if (tag === "WatchSlack") return live({ ...READY, ...given.slack })
    if (tag === "OpenThread") {
      links.push(payload.link)
      return Effect.succeed(idOf(1))
    }
    if (tag === "WatchWatches") return Stream.fromQueue(watches)
    return tag === "WatchFeed" ? Stream.fromQueue(feeds) : Effect.never
  }
  const shortcuts = new Map<string, ShortcutSpec>()
  const host = {
    composer: {},
    launch: (input: LaunchInput) => launched.push(input),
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
    follow: async (view: WatchesView) => {
      Queue.offerUnsafe(watches, view)
      await settle()
    },
    shortcuts,
    links,
    launched,
    sent,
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

describe("my reply, from what happens in Slack", () => {
  const field = () => document.querySelector<HTMLTextAreaElement>("[role=dialog] textarea")
  const reply = async (page: Awaited<ReturnType<typeof open>>, line: string) => {
    const row = lineOf(line)?.closest<HTMLElement>("[data-list-key]")
    await act(async () => row?.focus())
    await act(async () => page.shortcuts.get("slack.reply")?.run())
    await settle()
    return row
  }

  it("is written by its key, says who sees it, and leaves for the thread of the message", async () => {
    const page = await open({
      feed: feedOf([wrote(1), wrote(3, { thread: idOf(1), reply: true })]),
    })
    const row = await reply(page, idOf(3))
    const said = document.querySelector("[role=dialog]")?.textContent
    expect(said).toContain("Seen by everyone in #backend")
    expect(said).toContain("Slack shows the name of my app beside it")
    expect(document.activeElement).toBe(field())
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        field(),
        "On it.",
      )
      field()?.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await act(async () => {
      const init = { key: "Enter", metaKey: true, bubbles: true, cancelable: true }
      field()?.dispatchEvent(new KeyboardEvent("keydown", init))
    })
    await settle()
    expect(page.sent).toEqual([{ thread: idOf(1), body: "On it." }])
    // Sent, it closes, and I am back where I was.
    expect(field()).toBeNull()
    expect(document.activeElement).toBe(row)
  })

  it("shows whom and what I answer, as it was when I opened it", async () => {
    const quoted = () => document.querySelector<HTMLElement>("[data-answered]")
    const bot = wrote(3, {
      thread: idOf(1),
      reply: true,
      from: null,
      as: "Léo Martin",
      bot: true,
      text: "Is *billing* down, <@U0ADA>?",
    })
    const page = await open({ feed: feedOf([wrote(1), wrote(2), bot]) })
    await reply(page, idOf(3))
    // The message I picked, not the first of its thread; an app never passes for a person.
    expect(quoted()?.textContent).toMatch(/^Léo MartinApp.*Is billing down, @Ada Lovelace\?$/)
    expect(quoted()?.querySelector("strong")?.textContent).toBe("billing")
    expect(quoted()?.querySelector(".line-clamp-4")).not.toBeNull()
    expect(field()?.compareDocumentPosition(quoted() as Node)).toBe(
      Node.DOCUMENT_POSITION_PRECEDING,
    )
    // The feed goes on, and forgets both: what I answer stays.
    await page.say(feedOf([wrote(9)], { people: {} }))
    expect(quoted()?.textContent).toContain("Is billing down, @Ada Lovelace?")
  })

  it("says who waits when the words are not here", async () => {
    const page = await open({ feed: feedOf([], { waiting: WAITING }) })
    await press(named("For me"))
    await reply(page, `asked:${idOf(2)}`)
    const quoted = document.querySelector("[data-answered]")?.textContent
    expect(quoted).toContain("Ana Diaz")
    expect(quoted).toContain("its words are not here")
  })

  it("stays open while it leaves: closing would stop nothing, nor say how it ended", async () => {
    const answer = Deferred.makeUnsafe<void, Refused>()
    const page = await open({ feed: feedOf([wrote(1)]), sending: Deferred.await(answer) })
    await reply(page, idOf(1))
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        field(),
        "On it.",
      )
      field()?.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await press(named("Send as me"))
    expect(page.sent).toHaveLength(1)
    expect(named("Cancel")?.hasAttribute("disabled")).toBe(true)
    await press(named("Close"))
    await key("Escape")
    expect(text()).not.toContain("Discard")
    expect(field()?.value).toBe("On it.")

    const message = SlackMessages.text("write.unread")
    Deferred.doneUnsafe(answer, Effect.fail(new Refused({ message })))
    await settle()
    expect(document.querySelector("[role=alert]")?.textContent).toContain("may have left")
    expect(named("Cancel")?.hasAttribute("disabled")).toBe(false)
  })

  it("has no way into a direct message, nor a channel I left", async () => {
    const page = await open({
      feed: feedOf([
        wrote(1, { channel: "D0ANA", direct: true }),
        wrote(2, { channel: "C0LEFT" }),
        wrote(3),
      ]),
    })
    expect(document.querySelectorAll("[data-reply-to]")).toHaveLength(1)
    await reply(page, idOf(1, "D0ANA"))
    await reply(page, idOf(2, "C0LEFT"))
    expect(field()).toBeNull()
  })
})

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
    expect(direct?.textContent).toContain("see evil.test · the docs")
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
    expect(text()).toContain("its words are not here, they are in Slack")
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

  it("keeps what I read once 500 new messages came", async () => {
    const all = (from: number) => Array.from({ length: MESSAGES_MAX }, (_, n) => wrote(from + n))
    const page = await open({ feed: feedOf(all(0)) })
    const before = lines()
    await scrollTo(300)
    await page.say(feedOf(all(520)))
    expect(lines()).toEqual(before)
    expect(text()).not.toContain("Nothing yet")
    expect(named("500 new messages")).toBeDefined()
  })

  it("moves nothing in a thread unfolded, nor for a banner, while I read further down", async () => {
    const thread = idOf(1)
    const heard = [wrote(1), wrote(2, { thread, reply: true })]
    const page = await open({ feed: feedOf(heard), channel: { state: "shared" } })
    await press(lineOf(idOf(2))?.querySelector<HTMLElement>("[data-row-link]"))
    await scrollTo(300)
    await page.say(feedOf([...heard, wrote(3, { thread, reply: true })]))
    expect(lineOf(idOf(2))?.querySelectorAll("ol li")).toHaveLength(2)
    await press(named("1 new message"))
    expect(lineOf(idOf(2))?.querySelectorAll("ol li")).toHaveLength(3)
    expect(document.querySelector("[data-feed-scroll] [data-tone=waiting]")).toBeNull()
    expect(document.querySelector("[data-above-feed] [data-tone=waiting]")).not.toBeNull()
  })

  it("scrolls as much as what stands above the feed grows, never as far as the top", async () => {
    const real = globalThis.ResizeObserver
    const resized = new Set<() => void>()
    globalThis.ResizeObserver = class {
      readonly told: () => void
      constructor(callback: ResizeObserverCallback) {
        this.told = () => callback([], this)
      }
      observe(element: Element) {
        if (element.matches("[data-above-feed]")) resized.add(this.told)
      }
      unobserve() {}
      disconnect() {
        resized.delete(this.told)
      }
    }
    try {
      await open({ feed: feedOf([wrote(1), wrote(2)]) })
      const above = document.querySelector<HTMLElement>("[data-above-feed]")
      const box = document.querySelector<HTMLElement>("[data-feed-scroll]")
      if (above === null || box === null) throw new Error("not there")
      const grow = (height: number) => {
        Object.defineProperty(above, "offsetHeight", { value: height, configurable: true })
        for (const told of resized) told()
        return box.scrollTop
      }
      expect(grow(50)).toBe(0)
      await scrollTo(300)
      expect([grow(0), grow(50)]).toEqual([250, 300])
      await scrollTo(40)
      expect(grow(0)).toBeGreaterThan(8)
    } finally {
      globalThis.ResizeObserver = real
    }
  })

  it("puts the focus on the first message when I ask for the new ones", async () => {
    const page = await open({ feed: feedOf([wrote(1), wrote(2)]) })
    await scrollTo(300)
    await page.say(feedOf([wrote(1), wrote(2), wrote(3)]))
    named("1 new message")?.focus()
    await press(named("1 new message"))
    expect(document.activeElement?.getAttribute("data-list-key")).toBe(idOf(3))
    await key("j")
    expect(document.activeElement?.getAttribute("data-list-key")).toBe(idOf(2))
  })

  it("says a message is direct only when it is", async () => {
    await open({ feed: feedOf([wrote(1, { channel: "C0GONE" })]) })
    expect(text()).toContain("A channel I left")
    expect(text()).not.toContain("Direct message")
  })

  it("tells an app from the person whose name it takes, in a thread too", async () => {
    const thread = idOf(1)
    const reply = { thread, reply: true }
    await open({
      feed: feedOf([
        wrote(1, { from: "U0ANA" }),
        wrote(2, { ...reply, from: "B0BOT", as: "Ana Diaz", bot: true, edited: true }),
      ]),
    })
    await press(lineOf(idOf(2))?.querySelector<HTMLElement>("[data-row-link]"))
    const said = [...(lineOf(idOf(2))?.querySelectorAll("ol li") ?? [])].map(
      (one) => one.textContent,
    )
    expect(said[0]).not.toContain("App")
    expect(said[1]).toMatch(/^Ana Diaz App ·.+\(edited\)/)
  })

  it("says first where a link goes, whole on hover", async () => {
    const label = `https://bank.example/login?${"a".repeat(400)}`
    await open({ feed: feedOf([wrote(1, { text: `<https://evil.test/in|${label}>` })]) })
    const link = lineOf(idOf(1))?.querySelector<HTMLElement>('a[href="https://evil.test/in"]')
    expect(link?.textContent).toMatch(/^evil\.test\/in · https:\/\/bank\.example/)
    expect(link?.textContent?.length).toBeLessThan(150)
    expect(link?.title).toBe("https://evil.test/in")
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

  it("leads from a message to its thread, and works on it with a key", async () => {
    const thread = idOf(1)
    const page = await open({
      feed: feedOf([
        wrote(1, { channel: "D0ANA", thread: idOf(1, "D0ANA"), direct: true }),
        wrote(2, { thread, reply: true }),
      ]),
    })
    document.querySelector<HTMLElement>("[data-list-key]")?.focus()
    await act(async () => page.shortcuts.get("slack.work")?.run())
    await settle()
    expect(page.links).toHaveLength(1)
    expect(page.links[0]).toContain(`thread_ts=${tsOf(1)}`)
    expect(page.launched).toEqual([
      {
        targets: [{ kind: "slack.thread", id: thread }],
        subject: { kind: "session", name: "new" },
      },
    ])
    await key("Enter")
    await press(named("Open the thread"))
    expect(window.location.hash).toBe(`#/p/slack/thread/${thread}`)
    // A direct message has no page.
    await key("Enter")
    await press(lineOf(idOf(1, "D0ANA"))?.querySelector<HTMLElement>("[data-row-link]"))
    expect(named("Open the thread")).toBeUndefined()
  })

  it("asks for a link with a key", async () => {
    const page = await open({ feed: feedOf([wrote(1)]) })
    await act(async () => page.shortcuts.get("slack.paste")?.run())
    await settle()
    expect(document.querySelector("[role=dialog] input")).not.toBeNull()
    expect([...page.shortcuts.values()].flatMap((one) => one.keys)).toEqual(
      expect.arrayContaining(["o", "p", "w"]),
    )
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

  it("says what stops Slack before what it only lacks", async () => {
    const revoked = literal("Slack refused the token.")
    const source = { state: "failing", live: false, failingSince: NOW, message: revoked } as const
    const lacks = { missing: ["chat:write"] }
    await open({ slack: lacks, source, channel: { state: "refused" } })
    expect(text()).toContain("Slack refused the token.")
    expect(text()).not.toContain("chat:write")
    document.body.innerHTML = ""
    await open({ slack: { appToken: false }, source, channel: { state: "notSetUp" } })
    expect(text()).toContain("Slack refused the token.")
    expect(text()).not.toContain("add the app-level token")
    document.body.innerHTML = ""
    const message = SlackMessages.text("channel.lost")
    await open({ slack: lacks, channel: { state: "lost", nextAt: NOW + 20_000, message } })
    expect(text()).toContain("The live connection to Slack was cut.")
    expect(text()).not.toContain("chat:write")
    document.body.innerHTML = ""
    // The scope is what stops it: its own way out.
    const refused = SlackMessages.text("scope.missing", { scope: "channels:read" })
    await open({
      slack: { missing: ["channels:read"] },
      source: { ...source, message: refused },
    })
    expect(named("Show the new manifest")).toBeDefined()
  })

  it("waits for the feed without a word", async () => {
    await open({ feed: null })
    expect(document.querySelector("[aria-busy=true]")).not.toBeNull()
    expect(text()).not.toContain("Nothing yet")
  })
})

describe("the channels I follow, on the page of Slack", () => {
  const strip = () => document.querySelector<HTMLElement>("[data-followed-strip]")
  const rows = () =>
    [...document.querySelectorAll<HTMLElement>("[data-followed]")].map((one) => one.textContent)
  const brief = { text: "All good.", before: null, at: NOW - 60_000, run: "r", readTo: NOW }

  it("says where each stands, when it was updated and what it proposes", async () => {
    const page = await open({ feed: feedOf([wrote(1)]), runs: [runOf("r", "running")] })
    expect(strip()?.textContent).toContain("None yet")
    await page.follow({
      watches: [watching({ brief, replies: [REPLY] })],
      unreadable: [{ id: "C0BROKEN", file: "watches/C0BROKEN.json", reason: "bad JSON" }],
    })
    expect(rows()).toHaveLength(2)
    expect(rows()[0]).toContain("#incidents")
    expect(rows()[0]).toContain("Reading")
    expect(rows()[0]).toContain("updated 1 minute ago")
    expect(rows()[0]).toContain("1 reply proposed")
    expect(rows()[1]).toContain("C0BROKEN")
    expect(named("#incidents")?.getAttribute("href")).toBe("#/p/slack/channel/C0INCIDENTS")
  })

  it("is outside of what scrolls, after it: what I read stays where it is", async () => {
    const page = await open({ feed: feedOf([wrote(1), wrote(2)]) })
    await scrollTo(200)
    const box = document.querySelector<HTMLElement>("[data-feed-scroll]")
    await page.follow({ watches: [watching({ brief })], unreadable: [] })
    expect(box?.contains(strip())).toBe(false)
    expect(box?.compareDocumentPosition(strip() as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(box?.scrollTop).toBe(200)
    expect(lines()).toHaveLength(2)
  })

  it("opens the form to follow one with its key, and is not there before Slack is", async () => {
    const page = await open()
    await act(async () => page.shortcuts.get("slack.follow")?.run())
    expect(page.shortcuts.get("slack.follow")?.keys).toEqual(["f"])
    expect(window.location.hash).toBe("#/p/slack/follow")
    document.body.innerHTML = ""
    await open({ slack: { userToken: false, appToken: false, who: null } })
    expect(strip()).toBeNull()
  })
})
