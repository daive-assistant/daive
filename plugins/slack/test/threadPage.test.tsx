// @vitest-environment happy-dom
import { coreCatalogs, literal, Refused } from "@daive/sdk/contracts"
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
import { Effect, Layer, Stream } from "effect"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { SlackMessages } from "../src/messages.ts"
import {
  type FeedMessage,
  SLACK_URL,
  type SlackState,
  type ThreadView,
  threadIdOf,
  threadRoute,
} from "../src/shared/index.ts"
import { OpenThreadDialog } from "../src/web/components/OpenThreadDialog.tsx"
import { SlackClient } from "../src/web/data/slack.ts"
import { ThreadPage } from "../src/web/pages/ThreadPage.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, SlackMessages]) {
  catalogs.register(catalog)
}

const NOW = Date.now()
const tsOf = (n: number) => `${Math.floor(NOW / 1000) - 3_600 + n}.000100`
const ID = threadIdOf("C0BACKEND", tsOf(1))
const LINK = `https://acme.slack.com/archives/C0BACKEND/p${tsOf(1).replace(".", "")}`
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
const wrote = (n: number, more: Partial<FeedMessage> = {}): FeedMessage => ({
  id: threadIdOf("C0BACKEND", tsOf(n)),
  channel: "C0BACKEND",
  ts: tsOf(n),
  thread: ID,
  reply: n > 1,
  from: "U0ANA",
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
const VIEW: ThreadView = {
  id: ID,
  channel: "C0BACKEND",
  open: true,
  state: "waiting",
  from: "U0ANA",
  messages: [wrote(1, { forMe: "mentioned" }), wrote(2, { from: "U0LEO" })],
  leftOut: 0,
  readAt: NOW,
  problem: null,
  people: { U0LEO: "Léo Martin", U0ANA: "Ana Diaz", U0ADA: "Ada Lovelace" },
  channels: { C0BACKEND: { name: "backend", private: false, shared: false, followed: false } },
}
const CLOSED = { open: false, state: "quiet", from: null } as const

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

const render = async (
  page: ReactNode,
  given: { readonly view?: ThreadView; readonly refused?: string } = {},
) => {
  const links: Array<string> = []
  const plugin = (tag: string, payload: { readonly link: string }) => {
    if (tag === "WatchSlack") return Stream.concat(Stream.make(SLACK), Stream.never)
    if (tag === "WatchThread") {
      return given.view === undefined
        ? Stream.never
        : Stream.concat(Stream.make(given.view), Stream.never)
    }
    if (tag !== "OpenThread") return Effect.never
    links.push(payload.link)
    return given.refused === undefined
      ? Effect.succeed(ID)
      : Effect.fail(new Refused({ message: literal(given.refused) }))
  }
  const core = (tag: string) => (tag.startsWith("Watch") ? Stream.never : Effect.never)
  const shortcuts = new Map<string, ShortcutSpec>()
  const launched: Array<LaunchInput> = []
  const nothing = () => null
  const host = {
    composer: {},
    ActionsMenu: nothing,
    ActivityBadge: nothing,
    TargetLinks: nothing,
    WhatRanHere: nothing,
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
          <HostContext.Provider value={host}>{page}</HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return { links, shortcuts, launched }
}
const open = (view?: ThreadView, refused?: string) =>
  render(<ThreadPage params={{ id: ID }} />, {
    ...(view === undefined ? {} : { view }),
    ...(refused === undefined ? {} : { refused }),
  })

const text = () => document.body.textContent ?? ""
const said = () => [...document.querySelectorAll("[data-message]")].map((one) => one.textContent)
const named = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, a")].find((one) =>
    one.textContent?.trim().startsWith(name),
  )
const press = async (element: HTMLElement | undefined) => {
  if (element === undefined) throw new Error("not there")
  await act(async () => element.click())
  await settle()
}

describe("the page of a thread", () => {
  it("shows its messages, the oldest first, where it is and who waits for me", async () => {
    await open(VIEW)
    expect(document.querySelector("h1")?.textContent).toContain("Thread in #backend")
    expect(text()).toContain("Ana Diaz waits for me")
    expect(text()).toContain("1 reply")
    expect(said()).toHaveLength(2)
    expect(said()[0]).toMatch(/Ana Diaz.*message 1/)
    expect(said()[1]).toMatch(/Léo Martin.*message 2/)
    expect(named("Open in Slack")?.getAttribute("href")).toContain("/archives/C0BACKEND/p")
  })

  it("says how many messages it does not show", async () => {
    await open({ ...VIEW, leftOut: 3 })
    expect(text()).toContain("3 messages are not shown: they are in Slack")
    expect(text()).toContain("4 replies")
  })

  it("waits without a word while it is read", async () => {
    await open()
    expect(document.querySelector("[aria-busy=true]")).not.toBeNull()
    expect(text()).not.toContain("not open")
  })

  it("opens nothing by itself, and opens on my gesture", async () => {
    const page = await open({ ...VIEW, ...CLOSED, messages: [], readAt: null })
    expect(text()).toContain("This thread is not open.")
    expect(page.links).toEqual([])
    await press(named("Open it"))
    expect(page.links).toEqual([LINK])
  })

  it("keeps what it read once the thread waits no more, and says Claude reads it no more", async () => {
    await open({ ...VIEW, ...CLOSED, state: "answered" })
    expect(said()).toHaveLength(2)
    expect(text()).toContain("Answered")
    expect(text()).toContain("It waits for me no more")
    expect(named("Open it")).toBeDefined()
  })

  it("says why Slack does not give it, and keeps what it gave", async () => {
    await open({ ...VIEW, problem: literal("Slack is down.") })
    expect(text()).toContain("Slack is down.")
    expect(said()).toHaveLength(2)
  })

  it("offers my reply where I am in the channel, by its button and its key", async () => {
    const page = await open(VIEW)
    await act(async () => page.shortcuts.get("slack.thread.reply")?.run())
    await settle()
    expect(document.querySelector("[role=dialog]")?.textContent).toContain(
      "Seen by everyone in #backend",
    )
    // It waits for me: what I answer is what asks me something.
    expect(document.querySelector("[data-answered]")?.textContent).toMatch(/Ana Diaz.*message 1/)
  })

  it("offers no reply in a channel I left", async () => {
    const page = await open({ ...VIEW, channels: {} })
    expect(named("Reply")).toBeUndefined()
    await act(async () => page.shortcuts.get("slack.thread.reply")?.run())
    await settle()
    expect(document.querySelector("[role=dialog]")).toBeNull()
  })

  it("opens the thread before a session works on it, which goes on reading it", async () => {
    const page = await open(VIEW)
    await act(async () => page.shortcuts.get("slack.thread.work")?.run())
    await settle()
    expect(page.links).toEqual([LINK])
    expect(page.launched).toEqual([
      { targets: [{ kind: "slack.thread", id: ID }], subject: { kind: "session", name: "new" } },
    ])
  })

  it("launches nothing on a thread it could not open", async () => {
    const page = await open(VIEW, "Gone.")
    await press(named("Work on this"))
    expect([page.links, page.launched]).toEqual([[LINK], []])
  })
})

describe("a link I paste", () => {
  const paste = async (refused?: string) => {
    let closed = 0
    const page = await render(
      <OpenThreadDialog
        onClose={() => {
          closed += 1
        }}
        returnFocus={() => undefined}
      />,
      refused === undefined ? {} : { refused },
    )
    const input = document.querySelector<HTMLInputElement>("input")
    if (input === null) throw new Error("no field")
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, LINK)
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await act(async () => {
      document
        .querySelector("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await settle()
    return { ...page, closed: () => closed }
  }

  it("opens the thread and goes to its page", async () => {
    const page = await paste()
    expect(page.links).toEqual([LINK])
    expect(page.closed()).toBe(1)
    expect(window.location.hash).toBe(`#${threadRoute(ID)}`)
  })

  it("says under the field why it does not open", async () => {
    const page = await paste("Daive opens no direct message.")
    expect(page.closed()).toBe(0)
    expect(text()).toContain("Daive opens no direct message.")
    const input = document.querySelector("input")
    expect(input?.getAttribute("aria-invalid")).toBe("true")
    // Said to a screen reader too, and nothing on the field that HTML does not know.
    const why = document.getElementById(input?.getAttribute("aria-describedby") ?? "")
    expect(why?.textContent).toContain("Daive opens no direct message.")
    expect(input?.getAttributeNames()).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^(labelid|describedby)$/i)]),
    )
  })
})
