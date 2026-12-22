// @vitest-environment happy-dom
import {
  coreCatalogs,
  launchableOfAction,
  literal,
  type TargetSnapshot,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, DaiveClient, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { LoopsMessages } from "../src/messages.ts"
import { LOOP_DEF, LOOP_KIND } from "../src/server/application/loopKind.ts"
import { LoopsClient } from "../src/web/data/atoms.ts"
import { NewLoopPage } from "../src/web/pages/LoopFormPage.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, LoopsMessages]) {
  catalogs.register(catalog)
}

/** What the core lends the page: nothing of it is what these tests look at. */
const host = {
  SessionConversation: () => <div data-host="conversation" />,
  registerShortcut: () => () => undefined,
  toast: () => undefined,
  composer: { insert: () => false, focus: () => false, current: () => null },
} as unknown as AppHost

const roots = new Set<Root>()

const close = async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
}

afterEach(async () => {
  await close()
  sessionStorage.clear()
})

const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 5))
  })

const live = <A,>(value: A) => Stream.concat(Stream.make(value), Stream.never)

const all = <E extends HTMLElement>(selector: string) => [...document.querySelectorAll<E>(selector)]
/** The step on screen, the only one. */
const shown = () => {
  const [step, ...others] = all("[data-wizard-step]:not([hidden])")
  if (step === undefined || others.length > 0) throw new Error("not one step")
  return step
}
/** Goes to the step `name` by the list of steps, as I do. */
const goTo = async (name: string) => {
  const step = all('nav[aria-label="Steps"] button').find((one) => one.textContent?.includes(name))
  if (step === undefined) throw new Error(`no step ${name}`)
  await act(async () => step.click())
  await settle()
}
const press = async (name: string, within: ParentNode = document) => {
  const button = [...within.querySelectorAll<HTMLElement>("button, [role=radio]")].find(
    (one) => one.textContent?.trim().startsWith(name) || one.getAttribute("aria-label") === name,
  )
  if (button === undefined) throw new Error(`no button ${name}`)
  await act(async () => button.click())
  await settle()
}
const type = async (field: HTMLInputElement | HTMLTextAreaElement | null, text: string) => {
  if (field === null) throw new Error("no field")
  const proto = Object.getPrototypeOf(field)
  await act(async () => {
    field.focus()
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, text)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

const SHOP = {
  id: "shop",
  name: "shop",
  path: "/shop",
  kind: "folder",
  remote: null,
  defaultBranch: null,
  available: true,
  addedAt: 1,
} as unknown as Workspace

const TARGET: TargetSnapshot = {
  ref: { kind: WORKSPACE_KIND, id: "shop" },
  label: "shop",
  title: "shop",
  url: null,
  href: null,
  stages: [],
  name: "shop",
  branch: null,
  values: {},
  workspace: { _tag: "Found", workspace: "shop" },
  readAt: 0,
} as unknown as TargetSnapshot

/** The form of a new loop, and the commands it tried: how many started, how many were stopped. */
const open = async () => {
  const tries = { started: 0, stopped: 0 }
  const core = (tag: string) => {
    switch (tag) {
      case "WatchCatalog":
        return live({
          targetKinds: [
            {
              kind: WORKSPACE_KIND,
              plugin: "core",
              label: literal("Workspace"),
              plural: literal("Workspaces"),
              fields: [],
              stages: [],
              hasBranch: false,
              parses: false,
              events: [],
              views: [],
            },
          ],
          actionKinds: [],
          operations: [],
          functions: [],
          stores: [],
          tools: [],
          launchables: [launchableOfAction(LOOP_KIND, LOOP_DEF)],
          unlisted: [],
          schemas: [],
          variables: [],
        })
      case "WatchWorkspaces":
        return live([SHOP])
      case "WatchRuns":
        return live([])
      case "ListTargets":
        return Effect.succeed([{ _tag: "Found", snapshot: TARGET }])
      case "TryCommand":
        return Stream.suspend(() => {
          tries.started += 1
          return live({ stdout: "14 failed\n", stderr: "", end: null, durationMs: 10 })
        }).pipe(
          Stream.ensuring(
            Effect.sync(() => {
              tries.stopped += 1
            }),
          ),
        )
      default:
        return tag.startsWith("Watch") ? Stream.never : Effect.never
    }
  }
  const plugin = (tag: string) =>
    tag === "WatchLoops" ? live([]) : tag.startsWith("Watch") ? Stream.never : Effect.never
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={[
          [DaiveClient.runtime.layer as never, Layer.succeed(DaiveClient, core as never)],
          [LoopsClient.runtime.layer as never, Layer.succeed(LoopsClient, plugin as never)],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={host}>
            <NewLoopPage />
          </HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return tries
}

const altT = async () => {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT", altKey: true }))
  })
  await settle()
}

describe("the try of a loop's check, step by step", () => {
  it("goes on as I look at another step, and stops with the form", async () => {
    const tries = await open()
    await goTo("Check")
    await type(
      shown().querySelector('[data-field="check"] input, [data-field="check"] textarea'),
      "sh check.sh",
    )
    await press("Try it", shown())
    expect(tries).toEqual({ started: 1, stopped: 0 })
    expect(shown().textContent).toContain("14 failed")

    await goTo("Bounds")
    // Out of sight, its keys do nothing: they neither stop it nor start another.
    await altT()
    expect(tries).toEqual({ started: 1, stopped: 0 })

    await goTo("Check")
    expect(shown().textContent).toContain("14 failed")
    expect(shown().textContent).toContain("Running")
    await altT()
    expect(tries).toEqual({ started: 1, stopped: 1 })
    await altT()
    expect(tries).toEqual({ started: 2, stopped: 1 })

    await close()
    await settle()
    expect(tries).toEqual({ started: 2, stopped: 2 })
  })
})
