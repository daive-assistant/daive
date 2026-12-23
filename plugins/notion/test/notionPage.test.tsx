// @vitest-environment happy-dom
import { coreCatalogs, Refused, type TargetSummary } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, DaiveClient, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, assert, beforeEach, describe, it } from "@effect/vitest"
import { Effect, Layer, Stream } from "effect"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { NotionMessages } from "../src/messages.ts"
import type {
  FollowInput,
  FollowState,
  Looked,
  NotionPage as NotionPageRow,
  NotionState,
  PageDetail,
  PagesPage,
  ReadFailure,
} from "../src/shared/index.ts"
import { PageBeside } from "../src/web/components/PageAside.tsx"
import { NotionClient } from "../src/web/data/notion.ts"
import { NotionPage } from "../src/web/pages/NotionPage.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, NotionMessages]) {
  catalogs.register(catalog)
}

const toasts: Array<string> = []
/** What the core lends the page: nothing of it is what these tests look at. */
const host = {
  ActivityBadge: () => null,
  ActionsMenu: () => null,
  NextStepButton: () => null,
  TargetLinks: () => null,
  SessionLink: () => null,
  registerShortcut: () => () => undefined,
  toast: ({ title }: { readonly title: { readonly key: string } }) => toasts.push(title.key),
  composer: { insert: () => false, focus: () => false, current: () => null },
} as unknown as AppHost

const SOURCE = "11111111-1111-4111-8111-111111111111"
const PAGE = "22222222-2222-4222-8222-222222222222"
const NONE = { status: null, person: null, due: null, key: null }
const DATABASE = {
  id: SOURCE,
  database: null,
  title: "Tasks",
  url: "https://www.notion.so/tasks",
  properties: [
    {
      id: "state",
      name: "State",
      type: "status",
      options: [
        { name: "Doing", group: "doing" },
        { name: "Done", group: "done" },
      ],
    },
  ],
} as const

const STATE: FollowState = {
  follow: {
    id: "tasks",
    name: "Sprint board",
    what: {
      _tag: "Database",
      source: SOURCE,
      view: null,
      use: { ...NONE, status: "state" },
      show: [],
      notes: false,
    },
    workspace: null,
    outside: false,
  },
  database: DATABASE,
  icon: null,
  rows: 3,
  reading: false,
  cut: false,
  readAt: 1,
  failure: null,
  gone: [],
}

const ready = (change: Partial<Extract<NotionState, { _tag: "Ready" }>> = {}): NotionState => ({
  _tag: "Ready",
  me: null,
  workspace: null,
  failure: null,
  followed: [STATE],
  opened: [],
  notes: { follow: null, drafts: [] },
  drifted: [],
  writes: false,
  ...change,
})

const row = (id: string, title: string, group: NotionPageRow["group"]): NotionPageRow => ({
  id,
  title,
  url: `https://www.notion.so/${id}`,
  icon: null,
  source: SOURCE,
  key: null,
  status: group,
  group,
  person: null,
  due: null,
  properties: {},
  editedAt: "2026-12-22T10:00:00.000Z",
})
const PAGES: PagesPage = {
  items: [
    { page: row("a", "Drifted one", "todo"), activity: null, drifted: true },
    { page: row(PAGE, "Current one", "doing"), activity: null, drifted: false },
    { page: row("c", "Finished one", "done"), activity: null, drifted: false },
  ],
  total: 3,
  counts: { todo: 1, doing: 1, done: 1, none: 0 },
}
const DETAIL: PageDetail = {
  page: row(PAGE, "Current one", "doing"),
  database: DATABASE,
  text: {
    markdown: 'Hello\n\n<unknown url="x" />',
    truncated: false,
    notShown: 1,
    comments: [],
    readAt: 1,
  },
  shown: { _tag: "Followed", follow: "tasks" },
  work: { activity: null, sessions: [] },
  drift: null,
  unwatched: false,
  locked: false,
  failure: null,
}
const LOOKED: Looked = {
  _tag: "Database",
  title: "Tasks",
  sources: [{ id: SOURCE, title: "Tasks" }],
  source: DATABASE,
  views: [],
  view: null,
  filter: "none",
  rows: { count: 3, more: false },
  use: { ...NONE, status: "state" },
  show: [],
}
const NOT_FOUND = new Refused({ message: NotionMessages.text("state.notFound") })

const roots = new Set<Root>()
beforeEach(() => {
  window.location.hash = ""
  toasts.length = 0
})
afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((done) => setTimeout(done, ms))
  })

interface World {
  readonly state?: NotionState
  /** Whether Daive holds the page before it is opened, and whether Notion has it. */
  readonly held?: boolean
  readonly exists?: boolean
}

/** Mounts `node` on a Notion of three rows; every call it made. */
const mount = async (node: ReactNode, world: World = {}) => {
  const calls: Array<{ readonly tag: string; readonly payload: unknown }> = []
  let held = world.held ?? true
  const plugin = (tag: string, payload: unknown) => {
    calls.push({ tag, payload })
    switch (tag) {
      case "WatchNotion":
        return Stream.concat(Stream.succeed(world.state ?? ready()), Stream.never)
      case "WatchPages":
        return Stream.concat(Stream.succeed(PAGES), Stream.never)
      case "WatchPage":
        return held ? Stream.concat(Stream.succeed(DETAIL), Stream.never) : Stream.fail(NOT_FOUND)
      case "OpenPage":
        if (world.exists === false) return Effect.fail(NOT_FOUND)
        return Effect.sync(() => {
          held = true
        })
      case "LookAtAddress":
        return Effect.succeed(LOOKED)
      case "SaveFollow":
        return Effect.succeed({ ...(payload as FollowInput), id: "tasks" })
      default:
        return tag.startsWith("Watch") ? Stream.never : Effect.void
    }
  }
  const core = (tag: string) => (tag.startsWith("Watch") ? Stream.never : Effect.never)
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={[
          [DaiveClient.runtime.layer as never, Layer.succeed(DaiveClient, core as never)],
          [NotionClient.runtime.layer as never, Layer.succeed(NotionClient, plugin as never)],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={host}>{node}</HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return { calls, of: (tag: string) => calls.filter((one) => one.tag === tag) }
}

const said = () => document.body.textContent ?? ""
const button = (name: string) => {
  const found = [...document.querySelectorAll<HTMLElement>("button, a")].find(
    (one) => one.textContent?.trim().startsWith(name) || one.getAttribute("aria-label") === name,
  )
  if (found === undefined) throw new Error(`no button ${name} in: ${said()}`)
  return found
}
const press = async (name: string) => {
  await act(async () => button(name).click())
  await settle()
}

const failing = (kind: ReadFailure["kind"]): ReadFailure => ({
  kind,
  message: NotionMessages.text("state.unreadable"),
  nextAt: null,
})

describe("the list of my pages", () => {
  it("offers to connect before there is a token", async () => {
    await mount(<NotionPage params={{}} />, { state: { _tag: "NotConfigured" } })
    assert.include(said(), "Connect Notion")
    assert.strictEqual(button("Open settings").getAttribute("href"), "#/settings/plugins/notion")
  })

  it("offers to follow while I follow nothing", async () => {
    await mount(<NotionPage params={{}} />, { state: ready({ followed: [] }) })
    assert.include(said(), "You follow nothing yet.")
  })

  it("shows what changed first, by group, and folds what is done", async () => {
    await mount(<NotionPage params={{}} />)
    const text = said()
    assert.isBelow(text.indexOf("Drifted one"), text.indexOf("Current one"))
    assert.include(text, "Changed since Claude read it")
    assert.include(text, "In progress")
    assert.notInclude(text, "Finished one")
    await press("Show 1 complete")
    assert.include(said(), "Finished one")
  })

  it("keeps the rows of a database that is gone, and says it", async () => {
    const state = ready({ followed: [{ ...STATE, failure: failing("missing") }] })
    await mount(<NotionPage params={{}} />, { state })
    assert.include(said(), "Sprint board cannot be read any more.")
    assert.include(said(), "Current one")
  })

  it("says why nothing can be read: the token, the vault, a property gone", async () => {
    await mount(<NotionPage params={{}} />, { state: ready({ failure: failing("refused") }) })
    assert.include(said(), "Notion refused the token.")
    await mount(<NotionPage params={{}} />, { state: ready({ failure: failing("locked") }) })
    assert.include(said(), "Open the vault")
    const state = ready({ followed: [{ ...STATE, gone: ["status"] }] })
    await mount(<NotionPage params={{}} />, { state })
    assert.include(said(), "The property used as status is gone.")
  })
})

describe("a page beside the list", () => {
  it("is opened once, by my gesture, then watched again", async () => {
    const notion = await mount(<NotionPage params={{ id: PAGE }} />, { held: false })
    await settle()
    assert.deepStrictEqual(
      notion.of("OpenPage").map((one) => one.payload),
      [{ id: PAGE }],
    )
    assert.include(said(), "Hello")
    assert.include(said(), "Not shown here, open in Notion")
    assert.include(said(), "Claude may read it without asking: you follow it.")
  })

  it("says that it does not exist when Notion says so", async () => {
    await mount(<NotionPage params={{ id: PAGE }} />, { held: false, exists: false })
    assert.include(said(), "This page does not exist, or you cannot see it.")
  })

  it("asks nothing for an address that names no page", async () => {
    const notion = await mount(<NotionPage params={{ id: "nope" }} />)
    assert.include(said(), "This page does not exist, or you cannot see it.")
    assert.lengthOf(notion.of("OpenPage"), 0)
  })
})

describe("a page beside a session", () => {
  const target = { ref: { kind: "notion.page", id: PAGE } } as unknown as TargetSummary

  it("shows nothing to Claude because it is on screen", async () => {
    const notion = await mount(<PageBeside target={target} />, { held: false })
    assert.lengthOf(notion.of("OpenPage"), 0)
    await press("Show it to Claude")
    assert.lengthOf(notion.of("OpenPage"), 1)
    assert.include(said(), "Hello")
  })
})

describe("following", () => {
  it("reads the address, and saves what it guessed once I say so", async () => {
    window.location.hash = `#/p/notion?new=follow&address=${encodeURIComponent(
      `https://www.notion.so/Tasks-${SOURCE.replaceAll("-", "")}`,
    )}`
    const notion = await mount(<NotionPage params={{}} />)
    await settle(400)
    assert.lengthOf(notion.of("LookAtAddress"), 1)
    assert.include(said(), "3 rows, no filter")
    assert.include(said(), "To-do 0 · In progress 1 · Complete 1")
    assert.include(said(), "Claude may read all of it without asking.")
    assert.lengthOf(notion.of("SaveFollow"), 0)
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")
    const follow = [...(dialog?.querySelectorAll<HTMLElement>("button") ?? [])].find((one) =>
      one.textContent?.trim().startsWith("Follow"),
    )
    await act(async () => follow?.click())
    await settle()
    const [saved] = notion.of("SaveFollow")
    if (saved === undefined) throw new Error("nothing was saved")
    const { name, what } = saved.payload as FollowInput
    assert.strictEqual(name, "Tasks")
    assert.strictEqual(what._tag === "Database" ? what.use.status : null, "state")
    assert.deepStrictEqual(toasts, ["notion.follow.saved"])
    assert.isNull(document.querySelector("[role=dialog]"))
  })
})
