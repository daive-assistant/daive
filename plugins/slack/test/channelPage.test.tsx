// @vitest-environment happy-dom
import {
  type AutomationsView,
  type CatalogSnapshot,
  coreCatalogs,
  type Launchable,
  literal,
  NO_VAULT,
  type QueueView,
  Refused,
  type RuleView,
  type RunSummary,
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
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { SlackMessages } from "../src/messages.ts"
import {
  channelRoute,
  channelSettingsRoute,
  type Feed,
  type FeedMessage,
  type JoinedChannel,
  SLACK_URL,
  type SlackState,
  type WatchesView,
  type WatchView,
} from "../src/shared/index.ts"
import { SlackClient } from "../src/web/data/slack.ts"
import { ChannelPage } from "../src/web/pages/ChannelPage.tsx"
import { FollowPage } from "../src/web/pages/FollowPage.tsx"
import {
  AGENT,
  firingOf,
  folderOf,
  INCIDENTS,
  NOW,
  queueOf,
  REPLY,
  ruleOf,
  runOf,
  skippedOf,
  watching,
} from "./following.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, SlackMessages]) {
  catalogs.register(catalog)
}

const SLACK: SlackState = {
  url: SLACK_URL,
  userToken: true,
  appToken: true,
  who: {
    space: { id: "T0ACME", name: "Acme", url: "https://acme.slack.com/" },
    me: { id: "U0ADA", name: "ada" },
  },
  scopes: [],
  missing: [],
  writes: true,
}
const JOINED: ReadonlyArray<JoinedChannel> = [
  { id: "C0BACKEND", name: "backend", private: false, shared: false },
  { id: INCIDENTS, name: "incidents", private: false, shared: false },
]
const wrote = (n: number, channel: string, text: string): FeedMessage => ({
  id: `${channel}:${n}.000100`,
  channel,
  ts: `${Math.floor(NOW / 1000) - 3_600 + n}.000100`,
  thread: `${channel}:${n}.000100`,
  reply: false,
  from: "U0LEO",
  as: null,
  mine: false,
  bot: false,
  direct: false,
  forMe: null,
  text,
  files: [],
  edited: false,
})
const FEED: Feed = {
  messages: [wrote(3, INCIDENTS, "still slow"), wrote(2, "C0BACKEND", "elsewhere")],
  waiting: [{ id: REPLY.thread, channel: INCIDENTS, from: "U0ANA", askedTs: "1766484000.000100" }],
  gaps: [],
  people: { U0LEO: "Léo Martin", U0ANA: "Ana Diaz" },
  channels: {},
}
const BRIEF: NonNullable<WatchView["brief"]> = {
  text: "- Errors go **down**\n- The export is open",
  before: "- Errors go up\n- The export is open",
  at: NOW - 60_000,
  run: "run-1",
  readTo: NOW - 90_000,
}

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

interface Given {
  /** `null`: not read yet. */
  readonly watches?: ReadonlyArray<WatchView> | null
  readonly unreadable?: WatchesView["unreadable"]
  readonly rule?: Partial<RuleView>
  readonly firings?: AutomationsView["firings"]
  readonly runs?: ReadonlyArray<RunSummary>
  readonly queue?: QueueView
  readonly slack?: Partial<SlackState>
  readonly joined?: ReadonlyArray<JoinedChannel> | null
  readonly agents?: ReadonlyArray<Launchable>
  readonly plugins?: ReadonlyArray<string>
  readonly folders?: ReadonlyArray<string>
  readonly refused?: string
}

/** A page, what it asks of the plugin, and the way to have the channels I follow change. */
const mount = async (page: ReactNode, given: Given = {}) => {
  const watches = Effect.runSync(Queue.unbounded<WatchesView>())
  const say = async (all: ReadonlyArray<WatchView>) => {
    Queue.offerUnsafe(watches, { watches: all, unreadable: given.unreadable ?? [] })
    await settle()
  }
  const core = (tag: string) => {
    switch (tag) {
      case "WatchAutomations":
        return live({ rules: [ruleOf(given.rule)], firings: given.firings ?? [] })
      case "WatchRuns":
        return live(given.runs ?? [])
      case "WatchQueue":
        return given.queue === undefined ? Stream.never : live(given.queue)
      case "WatchVault":
        return live({ ...NO_VAULT, lock: "open", page: "http://127.0.0.1:4000" })
      case "WatchCatalog":
        return live({
          targetKinds: [],
          actionKinds: (given.plugins ?? []).map((plugin) => ({ kind: plugin, plugin })),
          operations: [],
          functions: [],
          stores: [],
          tools: [],
          launchables: given.agents ?? [AGENT],
          unlisted: [],
          schemas: [],
          variables: [],
        } as unknown as CatalogSnapshot)
      case "WatchPlugins":
        return live((given.plugins ?? []).map((id) => ({ manifest: { id }, state: "active" })))
      case "WatchWorkspaces":
        return live((given.folders ?? ["api", "docs"]).map((name) => folderOf(name)))
      default:
        return tag.startsWith("Watch") ? Stream.never : Effect.never
    }
  }
  const asked: Array<readonly [string, unknown]> = []
  const plugin = (tag: string, payload: unknown) => {
    switch (tag) {
      case "WatchSlack":
        return live({ ...SLACK, ...given.slack })
      case "WatchFeed":
        return live(FEED)
      case "WatchWatches":
        return Stream.fromQueue(watches)
      case "WatchJoinedChannels":
        return live(given.joined === undefined ? JOINED : given.joined)
      default:
        asked.push([tag, payload])
        return given.refused === undefined
          ? Effect.void
          : Effect.fail(new Refused({ message: literal(given.refused) }))
    }
  }
  const shortcuts = new Map<string, ShortcutSpec>()
  const nothing = () => null
  const host = {
    composer: {},
    WhatRanHere: nothing,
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
          <HostContext.Provider value={host}>{page}</HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  if (given.watches !== null) await say(given.watches ?? [watching({ brief: BRIEF })])
  await settle()
  return { asked, say, shortcuts }
}
const openChannel = (given?: Given) => mount(<ChannelPage params={{ id: INCIDENTS }} />, given)
const openSettings = (given?: Given) => mount(<FollowPage params={{ id: INCIDENTS }} />, given)
const openForm = (given?: Given) => mount(<FollowPage params={{}} />, { watches: [], ...given })

const text = () => document.body.textContent ?? ""
const named = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, a, [role=option]")].find((one) =>
    (one.getAttribute("aria-label") ?? one.textContent)?.trim().startsWith(name),
  )
const fields = () => [...document.querySelectorAll<HTMLTextAreaElement>("textarea")]
const write = async (field: HTMLTextAreaElement | undefined, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, value)
    field?.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}
const enter = async (field: HTMLTextAreaElement | undefined, more: KeyboardEventInit = {}) => {
  await act(async () => {
    const init = { key: "Enter", bubbles: true, cancelable: true, ...more }
    field?.dispatchEvent(new KeyboardEvent("keydown", init))
  })
  await settle()
}
const press = async (element: HTMLElement | null | undefined) => {
  if (element == null) throw new Error("not there")
  await act(async () => element.click())
  await settle()
}
const type = async (input: Element | null, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value)
    input?.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

describe("the page of a channel I follow", () => {
  it("shows its brief, when it was written and of how many messages, and its run", async () => {
    await openChannel({ firings: [firingOf("run-1", 6)] })
    expect(document.querySelector("h1")?.textContent).toContain("#incidents")
    expect(text()).toContain("6 messages read")
    expect(text()).toContain("Up to date")
    expect(document.querySelector("[data-brief] strong")?.textContent).toBe("down")
    expect(named("Run")?.getAttribute("href")).toBe("#/runs/run-1")
    // It starts alone and nothing holds it: nothing more is said.
    expect(text()).not.toContain("before each reading")
  })

  it("shows a new brief as it comes, and what it changed", async () => {
    const page = await openChannel({ watches: [watching()] })
    expect(text()).toContain("No brief yet")
    expect(named("What changed")).toBeUndefined()
    await page.say([watching({ brief: BRIEF })])
    expect(document.querySelector("[data-brief]")?.textContent).toContain("Errors go down")
    await press(named("What changed"))
    const compared = document.querySelector("[data-brief]")?.textContent
    expect(compared).toContain("Errors go up")
    expect(compared).toContain("Errors go **down**")
    await press(named("The brief alone"))
    expect(document.querySelector("[data-brief]")?.textContent).not.toContain("Errors go up")
  })

  it("shows the live messages of this channel alone", async () => {
    await openChannel()
    expect(document.querySelectorAll("[data-line]")).toHaveLength(1)
    expect(text()).toContain("still slow")
    expect(text()).not.toContain("elsewhere")
  })

  it("says whom a reply answers, why, who sees it, and that its thread moved", async () => {
    const replies = [
      { ...REPLY, moved: true },
      { ...REPLY, id: "r2", state: "dismissed" as const },
    ]
    await openChannel({ watches: [watching({ replies })] })
    const rows = document.querySelectorAll("[data-reply]")
    expect(rows).toHaveLength(1)
    const said = rows[0]?.textContent
    expect(said).toContain("To Ana Diaz")
    expect(said).toContain("“Ana asks whether the export works again.”")
    expect(fields().map((one) => one.value)).toEqual(["The rollback is out, the errors go down."])
    expect(said).toContain("Seen by everyone in #incidents")
    expect(said).toContain("Slack shows the name of my app beside it")
    expect(said).toContain("The thread moved since.")
    expect(named("Copy the reply")).toBeDefined()
  })

  it("sends a reply as I corrected it, by Mod+Enter in its field or by its button", async () => {
    const page = await openChannel({ watches: [watching({ replies: [REPLY] })] })
    const sent = (body: string) => ["SendReply", { thread: REPLY.thread, body, proposal: "r1" }]
    await enter(fields()[0])
    await enter(fields()[0], { metaKey: true, isComposing: true })
    expect(page.asked).toEqual([])
    await write(fields()[0], "It is out.")
    // What I typed outlives what Claude proposes next.
    await page.say([watching({ replies: [{ ...REPLY, body: "Another one." }] })])
    expect(fields()[0]?.value).toBe("It is out.")
    await enter(fields()[0], { metaKey: true })
    expect(page.asked).toEqual([sent("It is out.")])
    await press(named("Back to what Claude wrote"))
    expect(fields()[0]?.value).toBe("Another one.")
    await press(named("Send as me"))
    expect(page.asked).toEqual([sent("It is out."), sent("Another one.")])
    await write(fields()[0], "  ")
    await enter(fields()[0], { ctrlKey: true })
    expect(page.asked).toHaveLength(2)
  })

  it("keeps the reply that did not leave in its field, and says why", async () => {
    const watches = [watching({ replies: [REPLY] })]
    await openChannel({ watches, refused: "Slack did not answer." })
    await write(fields()[0], "It is out.")
    await press(named("Send as me"))
    expect(document.querySelector("[role=alert]")?.textContent).toContain("Slack did not answer.")
    expect(fields()[0]?.value).toBe("It is out.")
    await write(fields()[0], "It is out!")
    expect(document.querySelector("[role=alert]")).toBeNull()
  })

  it("sends nothing while I do not let Daive post, and says where I do", async () => {
    const watches = [watching({ replies: [REPLY] })]
    const page = await openChannel({ watches, slack: { writes: false } })
    expect(named("Send as me")?.hasAttribute("disabled")).toBe(true)
    await enter(fields()[0], { metaKey: true })
    expect(page.asked).toEqual([])
    expect(named("Allow it in the settings")?.getAttribute("href")).toBe("#/settings/plugins/slack")
  })

  it("dismisses a reply by its button and by its key, and says why it could not", async () => {
    const watches = [watching({ replies: [REPLY] })]
    const page = await openChannel({ watches, refused: "The file could not be written." })
    await press(named("Dismiss"))
    await act(async () => page.shortcuts.get("slack.channel.dismiss")?.run())
    await settle()
    const sent = ["DismissReply", { channel: INCIDENTS, reply: "r1" }]
    expect(page.asked).toEqual([sent, sent])
    expect(page.shortcuts.get("slack.channel.dismiss")?.keys).toEqual(["e"])
  })

  it("dismisses by its key the reply that has the focus, never one of several without it", async () => {
    const replies = [REPLY, { ...REPLY, id: "r2", thread: `${INCIDENTS}:1766484009.000100` }]
    const page = await openChannel({ watches: [watching({ replies })] })
    const dismiss = async () => {
      await act(async () => page.shortcuts.get("slack.channel.dismiss")?.run())
      await settle()
    }
    await dismiss()
    expect(page.asked).toEqual([])
    const second = document.querySelector<HTMLElement>('[data-reply="r2"]')
    await act(async () => second?.closest<HTMLElement>("[data-list-key]")?.focus())
    await dismiss()
    expect(page.asked).toEqual([["DismissReply", { channel: INCIDENTS, reply: "r2" }]])
  })

  it("dismisses nothing by its key while a live message has the focus", async () => {
    const page = await openChannel({ watches: [watching({ replies: [REPLY] })] })
    const line = document.querySelector("[data-line]")?.closest<HTMLElement>("[data-list-key]")
    await act(async () => line?.focus())
    expect(document.activeElement).toBe(line)
    await act(async () => page.shortcuts.get("slack.channel.dismiss")?.run())
    await settle()
    expect(page.asked).toEqual([])
  })

  it("pauses, and goes on", async () => {
    const page = await openChannel()
    await press(named("Pause"))
    await page.say([watching({ paused: true })])
    expect(text()).toContain("what is written there launches nothing")
    await press(named("Resume"))
    expect(page.asked).toEqual([
      ["PauseWatch", { channel: INCIDENTS, paused: true }],
      ["PauseWatch", { channel: INCIDENTS, paused: false }],
    ])
  })

  it("says it asks me first, and where I let it start alone", async () => {
    await openChannel({ rule: { standing: "ask", allowed: null } })
    expect(text()).toContain("It asks me before each reading.")
    expect(named("Let it start alone")?.getAttribute("href")).toBe(
      `#${channelSettingsRoute(INCIDENTS)}`,
    )
  })

  it("says what I allowed changed", async () => {
    await openChannel({ rule: { standing: "changed" } })
    expect(text()).toContain("What I let start alone changed since")
  })

  it("says the queue's own reason when a reading is held, and how many messages wait", async () => {
    const held = { runs: [runOf("q", "queued")], firings: [firingOf("q", 12)] }
    await openChannel({ ...held, queue: queueOf("q", { alonePaused: true }) })
    expect(text()).toContain("Automations are paused.")
    expect(text()).toContain("12 messages wait")
    expect(named("Open the run")?.getAttribute("href")).toBe("#/runs/q")
    expect(text()).toContain("Waits in the queue")
  })

  it("says Claude's limit, and the cap of the day in the core's words", async () => {
    const held = { runs: [runOf("q", "queued")], firings: [firingOf("q", 1)] }
    await openChannel({ ...held, queue: queueOf("q", { quotaUntil: NOW + 60_000 }) })
    expect(text()).toContain("Claude's limit is reached.")
    document.body.innerHTML = ""
    const note = literal("It started 40 times today, its limit.")
    await openChannel({ ...held, queue: queueOf("q", {}, { approval: true, note }) })
    expect(text()).toContain("It started 40 times today, its limit.")
    expect(text()).toContain("Waits for my go-ahead")
  })

  it("keeps the brief of before when the last reading failed", async () => {
    await openChannel({ runs: [runOf("f", "failed")] })
    expect(text()).toContain("The last reading failed. The brief is the one of")
    expect(named("Open the run")?.getAttribute("href")).toBe("#/runs/f")
    expect(document.querySelector("[data-brief] strong")?.textContent).toBe("down")
  })

  it("says why the last messages were not read, and where I change it", async () => {
    await openChannel({ runs: [runOf("run-1", "succeeded")], firings: [skippedOf(NOW)] })
    expect(text()).not.toContain("Up to date")
    expect(text()).toContain("The last reading did not start")
    expect(text()).toContain("The folder of this channel is gone.")
    expect(named("Change how I follow it")?.getAttribute("href")).toBe(
      `#${channelSettingsRoute(INCIDENTS)}`,
    )
  })

  it("says its agent is gone, and where I pick another", async () => {
    await openChannel({ rule: { sight: null, standing: "unknown" } })
    expect(text()).toContain("The agent that reads this channel is gone")
    expect(named("Pick another agent")).toBeDefined()
  })

  it("says its agent may not follow it any more, why, and where I pick another", async () => {
    const agents = [{ ...AGENT, tools: ["slack.post_reply"] } as unknown as Launchable]
    await openChannel({ agents, rule: { enabled: false, standing: "changed" } })
    expect(text()).toContain("Its agent cannot follow it any more")
    expect(text()).toContain("it may post replies in Slack")
    expect(text()).not.toContain("it asks me again before each reading")
    expect(named("Pick another agent")).toBeDefined()
  })

  it("says how many messages are in no brief", async () => {
    await openChannel({ watches: [watching({ brief: BRIEF, unread: 3 })] })
    expect(text()).toContain("3 messages not read yet")
    expect(text()).not.toContain("Up to date")
  })

  it("says I left the channel, by the name it had", async () => {
    await openChannel({ watches: [watching({ name: null })] })
    expect(document.querySelector("h1")?.textContent).toContain("#incidents")
    expect(text()).toContain("I am not in this channel any more")
  })

  it("waits without a word, then says it is not one I follow, or that its file does not read", async () => {
    const page = await openChannel({ watches: null })
    expect(document.querySelector("[aria-busy=true]")).not.toBeNull()
    await page.say([])
    expect(text()).toContain("I do not follow this channel")
    document.body.innerHTML = ""
    const file = `watches/${INCIDENTS}.json`
    await openChannel({ watches: [], unreadable: [{ id: INCIDENTS, file, reason: "bad JSON" }] })
    expect(text()).toContain(file)
    expect(text()).toContain("bad JSON")
  })
})

describe("the form to follow a channel", () => {
  it("says what is read and where it goes, and what I did not pick once I try", async () => {
    const page = await openForm()
    // What is read and where it goes is said before anything is saved.
    expect(text()).toContain("It leaves for Anthropic")
    expect(text()).toContain("Never a direct message")
    expect(text()).not.toContain("Whether it starts alone")
    await press(named("Follow it"))
    expect(page.asked).toEqual([])
    expect(text()).toContain("Pick a channel.")
    expect(text()).toContain("Pick a folder.")

    await press(document.querySelector<HTMLElement>("[role=combobox]"))
    await press(named("#incidents"))
    expect(text()).not.toContain("Pick a channel.")
  })

  it("follows the channel I pick, and goes to where I let it start alone", async () => {
    const page = await openForm({ folders: ["api"] })
    await press(document.querySelector<HTMLElement>("[role=combobox]"))
    await press(named("#incidents"))
    await press(named("Follow it"))
    const { channel, agent, workspace, quietMs, atMostMs, perDay } = watching()
    expect(page.asked).toEqual([
      ["SaveWatch", { channel, agent, workspace, quietMs, atMostMs, perDay }],
    ])
    expect(window.location.hash).toBe("")
    await page.say([watching()])
    expect(window.location.hash).toBe(`#${channelSettingsRoute(INCIDENTS)}`)
  })

  it("offers no channel I follow already", async () => {
    await openForm({ watches: [watching()] })
    await press(document.querySelector<HTMLElement>("[role=combobox]"))
    expect(text()).toContain("I follow it already")
  })

  it("says there is no agent for it, and makes one from the template", async () => {
    await openForm({ agents: [], plugins: ["agents"] })
    expect(text()).toContain("No agent of mine can follow a channel yet.")
    expect(named("Make one from the template")?.getAttribute("href")).toBe(
      "#/p/agents/new?template=follow-channel",
    )
  })

  it("says when Slack did not say where I am, or I am in no channel", async () => {
    await openForm({ joined: null })
    expect(text()).toContain("Slack did not say yet which channels I am in.")
    document.body.innerHTML = ""
    await openForm({ joined: [] })
    expect(text()).toContain("I am in no channel Daive can hear.")
  })
})

describe("how I follow a channel", () => {
  it("has the core's own choice of whether it starts alone, and what it would start", async () => {
    await openSettings({ rule: { standing: "ask", allowed: null } })
    expect(document.querySelector("h1")?.textContent).toContain("How I follow #incidents")
    expect(text()).toContain("each burst of messages waits for my go-ahead")
    expect(document.querySelectorAll("[role=radio]")).toHaveLength(2)
  })

  it("saves what I change, once it can be, and says why it is refused", async () => {
    const page = await openSettings({ refused: "This agent is gone: pick another one." })
    const input = document.querySelector("input[inputmode=numeric]")
    await type(input, "0")
    expect(text()).toContain("Between 1 and 100 times a day.")
    await press(named("Save"))
    expect(page.asked).toEqual([])
    await type(input, "12")
    await press(named("Save"))
    const { channel, agent, workspace, quietMs, atMostMs } = watching()
    expect(page.asked).toEqual([
      ["SaveWatch", { channel, agent, workspace, quietMs, atMostMs, perDay: 12 }],
    ])
    expect(text()).toContain("This agent is gone: pick another one.")
  })

  it("says the agent or the folder that is gone", async () => {
    await openSettings({ watches: [watching({ agent: "gone", workspace: "nowhere" })] })
    expect(text()).toContain("This agent is gone, follows no channel any more")
    expect(text()).toContain("This agent does not work in this folder")
  })

  it("stops following once I confirm, and says what goes", async () => {
    window.location.hash = `#${channelRoute(INCIDENTS)}/settings`
    const page = await openSettings()
    await press(named("Stop following"))
    expect(text()).toContain("Its brief and its proposed replies are erased")
    expect(page.asked).toEqual([])
    const dialog = document.querySelector("[role=alertdialog], [role=dialog]")
    const confirm = [...(dialog?.querySelectorAll("button") ?? [])].find(
      (one) => one.textContent === "Stop following",
    )
    await press(confirm)
    expect(page.asked).toEqual([["RemoveWatch", { channel: INCIDENTS }]])
    expect(window.location.hash).toBe("#/p/slack")
  })
})
