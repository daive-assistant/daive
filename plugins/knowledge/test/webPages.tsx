import {
  type CatalogSnapshot,
  coreCatalogs,
  literal,
  NO_VAULT,
  type TargetKindInfo,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import {
  type AppHost,
  DaiveClient,
  HostContext,
  type PageProps,
  type ShortcutSpec,
  sdkWebCatalogs,
} from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, Stream } from "effect"
import { act, type ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { KnowledgeMessages } from "../src/messages.ts"
import type {
  Home,
  Ontology,
  Proof,
  Relation,
  Thing,
  ThingPage,
  ThingRow,
} from "../src/shared/index.ts"
import { KnowledgeClient } from "../src/web/data/knowledge.ts"

/** What the tests of the pages share: a base as the server would say it, and a page mounted on it. */

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const NOW = Date.now()

export const ONTOLOGY: Ontology = {
  version: 1,
  base: "team-7f3a",
  types: [
    { name: "Issue", description: "What is to do.", from: ["linear.issue"] },
    {
      name: "Pitfall",
      description: "What cost us time once.",
      fields: [
        {
          name: "severity",
          type: "string",
          label: literal("Severity"),
          description: "How bad it is.",
          required: true,
        },
      ],
    },
    { name: "Service", description: "What runs." },
  ],
  relations: [
    { name: "AFFECTS", description: "It hurts it.", from: ["Pitfall"], to: ["Service"] },
    { name: "FOUND_IN", description: "Where it was seen.", from: ["Pitfall"], to: ["Issue"] },
  ],
}

export const proofOf = (more: Partial<Proof> = {}): Proof => ({
  by: "me",
  at: NOW - 60_000,
  batch: "b1",
  session: null,
  source: null,
  quote: null,
  trust: "own",
  ...more,
})

export const rowOf = (id: string, more: Partial<ThingRow> = {}): ThingRow => ({
  id,
  type: "Pitfall",
  title: `Title of ${id}`,
  label: null,
  summary: null,
  proof: proofOf(),
  issues: [],
  ...more,
})

export const homeOf = (more: Partial<Home> = {}): Home => ({
  state: { _tag: "Connected", version: "2026.05", edition: "community" },
  ontology: { document: ONTOLOGY, issues: [], digest: "o1", file: "/p/knowledge/ontology.json" },
  counts: { Pitfall: 2, Service: 1 },
  latest: [rowOf("p1")],
  contradictions: 0,
  misfits: 0,
  batches: [],
  suggestions: [],
  inbox: [],
  writesAlone: true,
  origin: "http://127.0.0.1:7474",
  meaning: true,
  feeding: null,
  ...more,
})

const relationOf = (id: string, name: string, from: string, to: string): Relation => ({
  id,
  name,
  from,
  to,
  proof: proofOf(),
  issues: [],
})

/** « Webhooks are sent twice », written by Claude, which hurts a service and is contradicted. */
export const pageOf = (more: Partial<Thing> = {}): ThingPage => {
  const row = rowOf("p1", {
    title: "Webhooks are sent twice",
    summary: "They are sent again after 10 s.",
    proof: proofOf({
      by: "claude",
      session: "s1",
      source: "Session Fix the webhook",
      quote: "it retries after ten seconds",
    }),
  })
  return {
    thing: {
      ...row,
      text: "Answer **first**, work later.",
      fields: { severity: "high" },
      target: null,
      ...more,
    },
    around: {
      things: [
        row,
        rowOf("s1", { type: "Service", title: "Billing" }),
        rowOf("p2", { title: "Webhooks are sent once" }),
      ],
      relations: [
        relationOf("r1", "AFFECTS", "p1", "s1"),
        relationOf("r2", "CONTRADICTS", "p2", "p1"),
      ],
      cut: false,
    },
    contradicts: ["p2"],
  }
}

const KIND = {
  kind: "linear.issue",
  plugin: "linear",
  label: literal("Issue"),
  plural: literal("Issues"),
  fields: [],
} as unknown as TargetKindInfo

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  KnowledgeMessages,
]) {
  catalogs.register(catalog)
}

/** A stream that says `value`, then stays open. */
export const live = <A,>(value: A) => Stream.concat(Stream.make(value), Stream.never)

type Answer = Effect.Effect<unknown, unknown> | Stream.Stream<unknown, unknown>
// biome-ignore lint/suspicious/noExplicitAny: each case reads the payload of its own RPC.
export type Answers = Readonly<Record<string, (payload: any) => Answer>>

const roots = new Set<Root>()

export const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 5))
  })

/** Leaves nothing behind: call it after each test. */
export const cleanUp = async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
  window.location.hash = ""
  localStorage.clear()
  sessionStorage.clear()
}

/** Mounts `Page` on what `answers` say; every call it made, and its shortcuts to press. */
export const mount = async (
  Page: ComponentType<PageProps>,
  answers: Answers,
  {
    params = {},
    hash = "",
  }: { readonly params?: PageProps["params"]; readonly hash?: string } = {},
) => {
  // happy-dom lays nothing out: the drawing measures nothing.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  window.location.hash = hash
  const calls: Array<{ readonly tag: string; readonly payload: unknown }> = []
  const shortcuts = new Map<string, ShortcutSpec>()
  const byDefault = (tag: string): Answer => (tag.startsWith("Watch") ? Stream.never : Effect.never)
  const plugin = (tag: string, payload: unknown) => {
    calls.push({ tag, payload })
    return answers[tag]?.(payload) ?? byDefault(tag)
  }
  const core = (tag: string, payload: unknown) => {
    if (answers[`core.${tag}`] !== undefined) return answers[`core.${tag}`]?.(payload)
    if (tag === "WatchCatalog") {
      return live({
        targetKinds: [KIND],
        functions: [],
        operations: [],
        schemas: [],
        stores: [],
        launchables: [],
        actionKinds: [],
      } as unknown as CatalogSnapshot)
    }
    return tag === "WatchVault" ? live(NO_VAULT) : byDefault(tag)
  }
  const host = {
    SessionLink: ({ session }: { readonly session: string }) => (
      <a href={`#/s/${session}`}>Session</a>
    ),
    SessionConversation: () => <div data-host="conversation" />,
    TargetChip: () => <span data-host="target" />,
    ActionsMenu: () => <button type="button">Actions</button>,
    registerShortcut: (spec: ShortcutSpec) => {
      shortcuts.set(spec.id, spec)
      return () => shortcuts.delete(spec.id)
    },
    toast: () => undefined,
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
          [KnowledgeClient.runtime.layer as never, Layer.succeed(KnowledgeClient, plugin as never)],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={host}>
            <Page params={params} />
          </HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return {
    calls,
    /** What the RPC `tag` was last asked. */
    asked: (tag: string) => calls.filter((one) => one.tag === tag).at(-1)?.payload,
    shortcut: async (id: string) => {
      const spec = [...shortcuts.values()].find((one) => one.id.endsWith(id))
      if (spec === undefined) throw new Error(`no shortcut ${id}`)
      await act(async () => spec.run())
      await settle()
    },
  }
}

export const said = () => document.body.textContent ?? ""

const nameOf = (one: Element) => one.getAttribute("aria-label") ?? one.textContent?.trim() ?? ""

/** The one that holds `name` in what it is called. */
export const named = (selector: string, name: string, within: ParentNode = document) => {
  const all = [...within.querySelectorAll<HTMLElement>(selector)]
  const found =
    all.find((one) => nameOf(one) === name) ?? all.find((one) => nameOf(one).startsWith(name))
  if (found === undefined)
    throw new Error(`no ${selector} ${name}, but ${all.map(nameOf).join(" | ")}`)
  return found
}

export const press = async (name: string, within: ParentNode = document) => {
  const button = named("button, [role=radio]", name, within)
  await act(async () => button.click())
  await settle()
}

/** The control under the label `name`. */
export const field = (name: string) => {
  const label = [...document.querySelectorAll<HTMLLabelElement>("label")].find((one) =>
    one.textContent?.trim().startsWith(name),
  )
  const control = label === undefined ? null : document.getElementById(label.htmlFor)
  if (!(control instanceof HTMLElement)) throw new Error(`no field ${name}`)
  return control
}

export const type = async (control: HTMLElement, text: string) => {
  await act(async () => {
    control.focus()
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), "value")?.set?.call(
      control,
      text,
    )
    control.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

export const leave = async (control: HTMLElement) => {
  await act(async () => control.blur())
  await settle()
}

/** Opens the list under the label `name`, and picks what starts with `option` in it. */
export const choose = async (name: string, option: string) => {
  const control = field(name)
  await act(async () => {
    control.focus()
    control.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
    control.click()
  })
  // A list that is read waits for me to stop typing.
  await act(async () => new Promise((done) => setTimeout(done, 300)))
  const found = named("[role=option]", option)
  await act(async () => {
    found.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }))
    found.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))
    found.click()
  })
  await settle()
}
