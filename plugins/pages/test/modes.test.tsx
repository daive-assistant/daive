// @vitest-environment happy-dom
// DAIVE-1 · Preuves : une page s'ouvre en mode Live (sans en-tête) et se modifie dans un mode
// Édition à part (`/v/:name/edit`), joint par « All pages » et par un crayon dans le menu.
// Ces tests échouent tant que les deux modes n'existent pas.
import { coreCatalogs } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import {
  type AppHost,
  DaiveClient,
  HostContext,
  type NavigationEntry,
  type PageProps,
  sdkWebCatalogs,
} from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, Stream } from "effect"
import { AsyncResult, type Atom, AtomRegistry } from "effect/reactivity"
import type { ComponentType, ReactNode } from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PagesMessages } from "../src/messages.ts"
import type { PageDocument } from "../src/shared/page.ts"
import type { PageEntry, PagesState } from "../src/shared/rpcs.ts"
import { draftsAtom, menuAtom, pagesAtom } from "../src/web/data/atoms.ts"
import web from "../src/web/index.tsx"
import { ListPage } from "../src/web/pages/ListPage.tsx"

vi.mock("@daive/plugin-templates/web", () => ({
  TemplateFrame: () => <div data-testid="view" />,
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const one of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, PagesMessages]) {
  catalogs.register(one)
}

const BOARD: PageDocument = {
  version: 1,
  title: "Software Factory",
  description: "Where my issues stand.",
  view: "board",
  script: "board",
}
const ENTRY = {
  name: "software-factory",
  file: "/project/pages/software-factory.json",
  document: BOARD,
  digest: "p",
  view: null,
  script: null,
  issues: [],
} as unknown as PageEntry
const STATE: PagesState = { pages: [ENTRY], views: [], scripts: [] }

const roots = new Set<Root>()
afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

/** The page component the plugin declares at `path`; `undefined` when it declares none. */
const pageAt = (path: string): ComponentType<PageProps> | undefined =>
  web.pages?.find((one) => one.path === path)?.component as ComponentType<PageProps> | undefined

const render = async (node: ReactNode) => {
  const core = (tag: string) => (tag.startsWith("Watch") ? Stream.never : Effect.never)
  const host = {
    composer: { insert: () => false, focus: () => false, current: () => null },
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
          [pagesAtom as never, AsyncResult.success(STATE) as never],
          [draftsAtom as never, AsyncResult.success([]) as never],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={host}>{node}</HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 0))
  })
}
const said = () => document.body.textContent ?? ""
const params = { name: ENTRY.name }

describe("a page opened from the menu, live", () => {
  it("shows its view alone: no header, no « Modify with Claude », no ⋮ menu", async () => {
    const Live = pageAt("/v/:name")
    expect(Live).toBeDefined()
    if (Live === undefined) return
    await render(<Live params={params} />)
    expect(said()).not.toContain("Modify with Claude")
    expect(document.querySelector('[aria-label="Actions of Software Factory"]')).toBeNull()
    expect(document.querySelector("h1")).toBeNull()
  })
})

describe("the same page, to edit it", () => {
  it("has a route of its own, `/v/:name/edit`, with the header of today", async () => {
    const Edit = pageAt("/v/:name/edit")
    expect(Edit).toBeDefined()
    if (Edit === undefined) return
    await render(<Edit params={params} />)
    expect(said()).toContain("Modify with Claude")
    expect(document.querySelector('[aria-label="Actions of Software Factory"]')).not.toBeNull()
  })

  it("is where « All pages » leads", async () => {
    await render(<ListPage />)
    const link = [...document.querySelectorAll("a")].find(
      (one) => one.textContent === "Software Factory",
    )
    expect(link?.getAttribute("href")).toBe("#/p/pages/v/software-factory/edit")
  })
})

describe("the rows of « Pages » in the menu", () => {
  const rows = (): ReadonlyArray<NavigationEntry> => {
    const registry = AtomRegistry.make({
      initialValues: [
        [pagesAtom, AsyncResult.success(STATE)],
        [draftsAtom, AsyncResult.success([])],
      ] as never,
    })
    const unmount = registry.mount(menuAtom as Atom.Atom<ReadonlyArray<NavigationEntry>>)
    const value = registry.get(menuAtom)
    unmount()
    return value
  }

  it("give each page a pencil to its edit mode, and none to « All pages »", () => {
    const [page, all] = rows() as ReadonlyArray<NavigationEntry & { readonly action?: unknown }>
    expect(page?.path).toBe("/v/software-factory")
    expect(page?.action).toMatchObject({ to: "/p/pages/v/software-factory/edit" })
    expect(all?.action).toBeUndefined()
  })
})
