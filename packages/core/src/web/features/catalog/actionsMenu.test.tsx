// @vitest-environment happy-dom
import {
  type ButtonLook,
  type CatalogSnapshot,
  coreCatalogs,
  type Launchable,
  literal,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import {
  DaiveClient,
  NO_SLOTS,
  type PluginSlots,
  SlotsContext,
  sdkWebCatalogs,
} from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, Stream } from "effect"
import { Atom } from "effect/reactivity"
import { Bot } from "lucide-react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, expect, it } from "vitest"
import { ActionsMenu } from "./components/ActionsMenu.tsx"
import { CatalogWebMessages } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const one of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, CatalogWebMessages]) {
  catalogs.register(one)
}

const KIND = "forge.merge_request"
const target = { kind: KIND, id: "1" }

const agent = (name: string, label: string, button?: ButtonLook): Launchable => ({
  subject: { kind: "agent", name },
  digest: "d",
  label: literal(label),
  description: literal(""),
  ...(button === undefined ? {} : { button }),
  inputs: [],
  outputs: [],
  bindings: [{ kind: KIND }],
  placement: { _tag: "Here" },
  effects: "read",
  issues: [],
})

const catalog: CatalogSnapshot = {
  targetKinds: [
    {
      kind: KIND,
      plugin: "forge",
      label: literal("Merge request"),
      plural: literal("Merge requests"),
      fields: [],
      stages: [],
      hasBranch: false,
      parses: false,
      events: [],
      views: [],
    },
  ],
  actionKinds: [{ kind: "agent", plugin: "agents", label: literal("Agent") }],
  operations: [],
  functions: [],
  stores: [],
  tools: [],
  launchables: [
    agent("review", "Review"),
    agent("rebase", "Rebase", { icon: "git-branch", color: "teal" }),
  ],
  unlisted: [],
  schemas: [],
  variables: [],
}

const slots: PluginSlots = {
  ...NO_SLOTS,
  actionLooks: new Map([["agent", { plugin: "agents", value: { icon: Bot } }]]),
}

const found = {
  _tag: "Found",
  snapshot: {
    ref: target,
    label: "!1",
    title: "A change",
    url: null,
    href: null,
    stages: [],
    name: "one",
    branch: null,
    values: {},
    workspace: { _tag: "None" },
    readAt: 0,
  },
}

/** What the server follows beside the catalog, each once; every other call stays unanswered. */
const WATCHED = {
  WatchWorkspaces: [],
  WatchTargets: [found],
}
const clientOf = (watched: Readonly<Record<string, unknown>>) => (tag: string) =>
  tag in watched
    ? Stream.concat(Stream.make(watched[tag]), Stream.never)
    : tag.startsWith("Watch")
      ? Stream.never
      : Effect.never

const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 0))
  })

let root: Root | null = null

afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ""
})

const mount = async (shown: CatalogSnapshot, given: PluginSlots = slots) => {
  const watched = { ...WATCHED, WatchCatalog: shown }
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <RegistryProvider
        initialValues={
          [
            [
              DaiveClient.runtime.layer,
              Layer.succeed(DaiveClient, clientOf(watched) as unknown as DaiveClient["Service"]),
            ],
          ] as never
        }
      >
        <I18nProvider language="en" registry={catalogs}>
          <SlotsContext value={given}>
            <ActionsMenu targets={[target]} />
          </SlotsContext>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return container
}

it("shows each action of a target with the icon and color I picked, else its kind's", async () => {
  const container = await mount(catalog)
  await act(async () => {
    container
      .querySelector("[data-actions]")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  })
  await settle()
  const iconOf = (label: string) =>
    [...document.querySelectorAll('[role="menuitem"]')]
      .find((item) => item.textContent?.includes(label))
      ?.querySelector("svg")
      ?.getAttribute("class")
  expect(iconOf("Rebase")).toMatch(/lucide-git-branch.*text-tint-teal-fg/)
  expect(iconOf("Review")).toMatch(/lucide-bot.*text-tint-violet-fg/)
})

it("has no icon when every action of the target is kept out of its menus", async () => {
  const hidden = catalog.launchables.map((one) => ({ ...one, inMenus: false }))
  const [, ...others] = hidden
  const none = await mount({ ...catalog, launchables: hidden })
  expect(none.querySelector("[data-actions]")).toBeNull()
  await act(async () => root?.unmount())
  const some = await mount({ ...catalog, launchables: [agent("review", "Review"), ...others] })
  expect(some.querySelector("[data-actions]")).not.toBeNull()
})

it("lists the pages that open on the target after its actions, and alone when there is no action", async () => {
  const page = (key: string, kind: string) => ({
    key,
    kind,
    label: literal(key),
    icon: Bot,
    route: (on: { readonly id: string }) => `/p/pages/v/${key}?on=${on.id}`,
  })
  const withPages: PluginSlots = {
    ...slots,
    targetPages: [
      {
        plugin: "pages",
        value: {
          id: "pages",
          label: literal("Pages"),
          pages: Atom.make([page("board", KIND), page("elsewhere", "other.kind")]),
        },
      },
    ],
  }
  const items = async (container: HTMLElement) => {
    await act(async () => {
      container
        .querySelector("[data-actions]")
        ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    await settle()
    return [...document.querySelectorAll('[role="menuitem"]')]
  }
  const both = await items(await mount(catalog, withPages))
  expect(both.map((one) => one.textContent).slice(-3)).toEqual(["Review", "Rebase", "board"])
  expect(both.at(-1)?.getAttribute("href")).toBe("#/p/pages/v/board?on=1")
  await act(async () => root?.unmount())
  document.body.innerHTML = ""
  const alone = await items(await mount({ ...catalog, launchables: [] }, withPages))
  expect(alone.map((one) => one.textContent)).toEqual(["board"])
})
