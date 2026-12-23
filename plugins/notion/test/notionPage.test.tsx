// @vitest-environment happy-dom
import { coreCatalogs, Refused, type TargetSummary } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, DaiveClient, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider, useAtomValue } from "@effect/atom-react"
import { afterEach, assert, beforeEach, describe, it } from "@effect/vitest"
import { Deferred, Effect, Layer, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { act, type ReactNode, useEffect, useState } from "react"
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
import { pageRoute, parsePage } from "../src/shared/index.ts"
import { PageBeside } from "../src/web/components/PageAside.tsx"
import { NotionClient } from "../src/web/data/notion.ts"
import plugin from "../src/web/index.tsx"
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
const OTHER = "33333333-3333-4333-8333-333333333333"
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
  /** What opening a page answers, one call after another; it opens past the last one. */
  readonly refusals?: ReadonlyArray<Refused>
  readonly close?: Effect.Effect<void, Refused>
  readonly detail?: Partial<PageDetail>
  readonly look?: (payload: LookInput) => Effect.Effect<Looked, Refused>
}

interface LookInput {
  readonly address: string
  readonly source?: string
  readonly view?: string | null
}

/** Mounts `node` on a Notion of three rows; every call it made. */
const mount = async (node: ReactNode, world: World = {}) => {
  const calls: Array<{ readonly tag: string; readonly payload: unknown }> = []
  let held = world.held ?? true
  const refusals = [...(world.refusals ?? [])]
  const plugin = (tag: string, payload: unknown) => {
    calls.push({ tag, payload })
    switch (tag) {
      case "WatchNotion":
        return Stream.concat(Stream.succeed(world.state ?? ready()), Stream.never)
      case "WatchPages":
        return Stream.concat(Stream.succeed(PAGES), Stream.never)
      case "WatchPage":
        return held
          ? Stream.concat(Stream.succeed({ ...DETAIL, ...world.detail }), Stream.never)
          : Stream.fail(NOT_FOUND)
      case "ClosePage":
        return world.close ?? Effect.void
      case "OpenPage": {
        const refusal = world.exists === false ? NOT_FOUND : refusals.shift()
        if (refusal !== undefined) return Effect.fail(refusal)
        return Effect.sync(() => {
          held = true
        })
      }
      case "LookAtAddress":
        return world.look?.(payload as LookInput) ?? Effect.succeed(LOOKED)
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

/** The page as the shell shows it: at the address of now. */
const Routed = () => {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  const id = /^#\/p\/notion\/page\/([^?]+)/.exec(hash)?.[1]
  return <NotionPage params={id === undefined ? {} : { id }} />
}
const goTo = async (route: string) => {
  await act(async () => {
    window.location.hash = route
  })
  await settle()
}
const write = async (field: HTMLInputElement, text: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    set?.call(field, text)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
/** The link of a row of the list: its checkbox has the same name. */
const rowOf = (title: string) => {
  const found = [...document.querySelectorAll<HTMLElement>("li a")].find(
    (one) => one.textContent?.trim() === title,
  )
  if (found === undefined) throw new Error(`no row ${title} in: ${said()}`)
  return found
}
const inDialog = (name: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find(
    (one) => one.textContent?.trim() === name,
  )
  if (found === undefined) throw new Error(`no ${name} in the dialog: ${said()}`)
  return found
}
const address = () => {
  const found = document.querySelector<HTMLInputElement>("[role=dialog] input[type=url]")
  if (found === null) throw new Error(`no address in: ${said()}`)
  return found
}
const openedPage = (id: string, title: string) => ({
  id,
  title,
  icon: null,
  key: null,
  at: 1,
  until: Date.UTC(2026, 11, 24, 14, 2),
})
const UNREACHABLE = new Refused({ message: NotionMessages.text("state.offlineNever") })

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

  it("does not say that I follow nothing when I follow pages alone", async () => {
    const page: FollowState = {
      ...STATE,
      follow: { ...STATE.follow, name: "Login need", what: { _tag: "Page", page: PAGE } },
      database: null,
    }
    await mount(<NotionPage params={{}} />, { state: ready({ followed: [page] }) })
    assert.notInclude(said(), "You follow nothing yet.")
    assert.include(said(), "You follow no database.")
  })

  it("shows the pages that changed and that the list does not hold", async () => {
    const state = ready({ opened: [openedPage(PAGE, "Current one")], drifted: ["a", OTHER] })
    await mount(<NotionPage params={{}} />, { state })
    const group = document.querySelector('ul[aria-label$="not in this list"]')
    const links = [...(group?.querySelectorAll("a") ?? [])].map((one) => one.getAttribute("href"))
    assert.deepStrictEqual(links, [`#/p/notion/page/${OTHER}`])
  })

  it("marks the opened page that changed", async () => {
    const state = ready({ opened: [openedPage(OTHER, "Login need")], drifted: [OTHER] })
    await mount(<NotionPage params={{}} />, { state })
    const line = button("Take it back from Claude").closest("li")
    assert.include(line?.textContent ?? "", "Changed since Claude read it")
  })

  it("says that a page is taken back only when it is", async () => {
    const state = ready({ opened: [openedPage(PAGE, "Salary review")] })
    window.location.hash = `#${pageRoute(PAGE)}`
    await mount(<Routed />, { state, close: Effect.fail(UNREACHABLE) })
    await press("Take it back from Claude")
    assert.deepStrictEqual(toasts, ["notion.state.offlineNever"])
    assert.strictEqual(window.location.hash, `#${pageRoute(PAGE)}`)
  })

  it("closes the page taken back", async () => {
    const state = ready({ opened: [openedPage(PAGE, "Salary review")] })
    window.location.hash = `#${pageRoute(PAGE)}`
    await mount(<Routed />, { state })
    await press("Take it back from Claude")
    assert.deepStrictEqual(toasts, ["notion.list.close.done"])
    assert.strictEqual(window.location.hash, "#/p/notion")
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
  it("is not shown to Claude by its address: a link in a text leads there too", async () => {
    window.location.hash = `#${pageRoute(PAGE)}`
    const notion = await mount(<Routed />, { detail: { shown: null } })
    assert.include(said(), "Hello")
    assert.include(said(), "Claude may not read it without asking.")
    await goTo("/p/notion")
    await goTo(pageRoute(PAGE))
    assert.lengthOf(notion.of("OpenPage"), 0)
    await press("Show it to Claude")
    assert.lengthOf(notion.of("OpenPage"), 1)
  })

  it("is offered to be shown when Daive does not hold it", async () => {
    const notion = await mount(<NotionPage params={{ id: PAGE }} />, { held: false })
    assert.lengthOf(notion.of("OpenPage"), 0)
    await press("Show it to Claude")
    assert.lengthOf(notion.of("OpenPage"), 1)
    assert.include(said(), "Hello")
  })

  it("is opened by a click on its row, once", async () => {
    const notion = await mount(<Routed />)
    await act(async () => rowOf("Current one").click())
    await settle()
    assert.strictEqual(window.location.hash, `#${pageRoute(PAGE)}`)
    assert.deepStrictEqual(
      notion.of("OpenPage").map((one) => one.payload),
      [{ id: PAGE }],
    )
    await goTo("/p/notion")
    await goTo(pageRoute(PAGE))
    assert.lengthOf(notion.of("OpenPage"), 1)
  })

  it("is opened by Enter on its row", async () => {
    const notion = await mount(<Routed />)
    await act(async () => {
      rowOf("Current one")
        .closest("li")
        ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    await settle()
    assert.lengthOf(notion.of("OpenPage"), 1)
  })

  it("is not opened by a click that leaves for another tab", async () => {
    const notion = await mount(<Routed />)
    await act(async () => {
      rowOf("Current one").dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
      )
    })
    await goTo(pageRoute(PAGE))
    assert.lengthOf(notion.of("OpenPage"), 0)
  })

  it("is opened by Opened today", async () => {
    const state = ready({ opened: [openedPage(OTHER, "Login need")] })
    const notion = await mount(<Routed />, { state })
    await press("Login need")
    assert.deepStrictEqual(
      notion.of("OpenPage").map((one) => one.payload),
      [{ id: OTHER }],
    )
  })

  it("is opened from the palette, then watched again", async () => {
    const Palette = () => {
      const found = useAtomValue(
        plugin.palette?.[0]?.search(
          `https://www.notion.so/Need-${PAGE.replaceAll("-", "")}`,
        ) as never,
      ) as AsyncResult.AsyncResult<ReadonlyArray<{ readonly run?: () => void }>>
      return (
        <button
          type="button"
          onClick={() => AsyncResult.isSuccess(found) && found.value[0]?.run?.()}
        >
          Pick
        </button>
      )
    }
    const notion = await mount(
      <>
        <Palette />
        <Routed />
      </>,
      { held: false },
    )
    await press("Pick")
    await settle()
    assert.strictEqual(parsePage(window.location.hash.split("/").at(-1) ?? ""), PAGE)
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
    await press("Show it to Claude")
    assert.include(said(), "This page does not exist, or you cannot see it.")
    assert.notInclude(said(), "Retry")
  })

  it("can be tried again once Notion is back", async () => {
    const notion = await mount(<NotionPage params={{ id: PAGE }} />, {
      held: false,
      refusals: [UNREACHABLE],
    })
    await press("Show it to Claude")
    assert.include(said(), "Notion cannot be reached.")
    await press("Retry")
    assert.lengthOf(notion.of("OpenPage"), 2)
    assert.include(said(), "Hello")
  })

  it("offers to follow the page that only my opening shows", async () => {
    window.location.hash = `#${pageRoute(PAGE)}`
    await mount(<Routed />, { detail: { shown: { _tag: "Opened", until: 1 } } })
    await act(async () => button("Follow it").click())
    await settle(400)
    assert.include(address().value, PAGE.replaceAll("-", ""))
    // Over the page, which stays.
    assert.match(window.location.hash, new RegExp(`^#${pageRoute(PAGE)}\\?`))
  })

  it("says nothing of following a page I follow", async () => {
    await mount(<NotionPage params={{ id: PAGE }} />)
    assert.notInclude(said(), "Follow it")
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

  it("can be tried again once Notion is back", async () => {
    await mount(<PageBeside target={target} />, { held: false, refusals: [UNREACHABLE] })
    await press("Show it to Claude")
    await press("Retry")
    assert.include(said(), "Hello")
  })

  it("says why Notion cannot be read: nothing above it does", async () => {
    await mount(<PageBeside target={target} />, {
      state: ready({ failure: failing("refused") }),
      detail: { failure: failing("refused"), text: null },
    })
    assert.include(said(), "Notion refused the token.")
    assert.include(said(), "Its text was never read here.")
  })

  it("promises no key it does not bind", async () => {
    const drift = { fields: ["text" as const], at: 1, sessions: ["s1"], patch: "" }
    const tooltip = async () => {
      await act(async () => button("Tell the session").focus())
      await settle(700)
      return document.querySelector("[role=tooltip]")
    }
    await mount(<PageBeside target={target} />, { detail: { drift } })
    assert.isNull(await tooltip())
    document.body.innerHTML = ""
    await mount(<NotionPage params={{ id: PAGE }} />, { detail: { drift } })
    assert.isNotNull(await tooltip())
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

  const at = (id: string) => `https://www.notion.so/Tasks-${id.replaceAll("-", "")}`
  const openOn = (id: string) => {
    window.location.hash = `#/p/notion?new=follow&address=${encodeURIComponent(at(id))}`
  }

  it("follows nothing of the address before while another is looked at", async () => {
    openOn(SOURCE)
    const notion = await mount(<NotionPage params={{}} />)
    await settle(400)
    assert.isFalse(inDialog("Follow").disabled)
    await write(address(), at(OTHER))
    await act(async () => {
      for (const mod of [{ metaKey: true }, { ctrlKey: true }]) {
        address().dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...mod }),
        )
      }
    })
    await settle()
    assert.lengthOf(notion.of("SaveFollow"), 0)
  })

  it("does not save the target before under an address refused", async () => {
    const notion = await mount(<NotionPage params={{}} />)
    await press("Change how I follow Sprint board")
    await settle(400)
    assert.isFalse(inDialog("Save").disabled)
    await write(address(), "nothing of Notion")
    await settle(400)
    assert.include(said(), "This is not the address of a Notion page or database.")
    assert.isTrue(inDialog("Save").disabled)
    await write(address(), "https://www.notion.so/tasks")
    await settle(400)
    assert.isFalse(inDialog("Save").disabled)
    assert.lengthOf(notion.of("SaveFollow"), 0)
  })

  it("says that nothing is gone of a database never read", async () => {
    const notion = await mount(<NotionPage params={{}} />, {
      state: ready({ followed: [{ ...STATE, database: null, readAt: null }] }),
    })
    await press("Change how I follow Sprint board")
    await settle(400)
    assert.notInclude(said(), "is gone")
    assert.include(said(), "Not read yet")
    await act(async () => inDialog("Save").click())
    await settle()
    const saved = notion.of("SaveFollow")[0]?.payload as FollowInput
    assert.deepStrictEqual(saved.what, STATE.follow.what)
  })

  it("keeps the choice of a view on screen, and its focus, while it is asked", async () => {
    openOn(SOURCE)
    const views = [{ id: "v1", name: "Sprint board" }]
    // The view's answer comes when the test says so: never by a clock a busy machine outruns.
    const answer = Deferred.makeUnsafe<void>()
    const notion = await mount(<NotionPage params={{}} />, {
      look: ({ view }) =>
        view === undefined
          ? Effect.succeed({ ...LOOKED, views } as Looked)
          : Effect.as(Deferred.await(answer), { ...LOOKED, views, view } as Looked),
    })
    await settle(400)
    const label = [...document.querySelectorAll("label")].find((one) => one.textContent === "View")
    const select = () => document.getElementById(label?.htmlFor ?? "")
    const before = select()
    if (before === null) throw new Error(`no view in: ${said()}`)
    // The one a form would send, under the trigger.
    const native = before.parentElement?.querySelector("select")
    await act(async () => {
      before.focus()
      if (native === null || native === undefined) throw new Error("no native select")
      native.value = "v1"
      native.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await settle(20)
    assert.lengthOf(notion.of("LookAtAddress"), 2)
    assert.include(said(), "Looking in Notion")
    assert.strictEqual(select(), before)
    assert.strictEqual(document.activeElement, before)
    assert.isTrue(inDialog("Follow").disabled)
    await Effect.runPromise(Deferred.succeed(answer, undefined))
    await settle(150)
    assert.strictEqual(select(), before)
    assert.isFalse(inDialog("Follow").disabled)
  })
})
