// @vitest-environment happy-dom
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import {
  type AloneSight,
  type CatalogSnapshot,
  coreCatalogs,
  type DryRuns,
  literal,
  type RuleView,
  type RunSummary,
} from "../contracts/index.ts"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { componentsCatalogs, Toaster } from "../ui/index.ts"
import { DaiveClient } from "./client.ts"
import { DryRunsTab } from "./DryRunsTab.tsx"
import { type AppHost, HostContext } from "./host.tsx"
import { sdkWebCatalogs } from "./messages.ts"
import type { ShortcutSpec } from "./plugin.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs]) {
  catalogs.register(catalog)
}

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const settle = () =>
  act(async () => {
    for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 0))
  })

const REVIEW = { kind: "agent", name: "review" } as const

const SIGHT: AloneSight = {
  subject: REVIEW,
  digest: "d2",
  inputs: {},
  on: ["gitlab.merge_request.commitsPushed"],
  where: {},
  whereOn: {},
  workspace: null,
}

const RULE: RuleView = {
  id: "review",
  name: "Review my merge requests",
  enabled: true,
  on: SIGHT.on,
  where: {},
  subject: REVIEW,
  inputs: {},
  owner: "core",
  since: 1,
  createdAt: 1,
  updatedAt: 1,
  allowed: null,
  shadow: { since: 1, seenAt: 1 },
  standing: "shadow",
  sight: SIGHT,
}

const runAt = (n: number): RunSummary =>
  ({
    id: `run-${n}`,
    subject: REVIEW,
    digest: "d1",
    label: literal("Review a merge request"),
    targets: { target: [{ kind: "gitlab.merge_request", id: `${n}`, label: `team/api!${n}` }] },
    launchedBy: { _tag: "Rule", rule: "core/review", event: `e-${n}`, depth: 1 },
    parent: null,
    status: "succeeded",
    createdAt: 100 + n,
    usage: { costUsd: 0.25 },
    shadow: true,
  }) as unknown as RunSummary

const DRY_RUNS: DryRuns = {
  runs: [5, 4, 3, 2, 1].map((n) => ({ run: runAt(n), held: n === 5 ? 2 : 0 })),
  total: 5,
  held: 2,
  failed: 0,
  costUsd: 1.25,
  unseen: 5,
}

const CATALOG = {
  targetKinds: [],
  actionKinds: [{ kind: "agent", plugin: "agents", label: literal("Agent"), dryRuns: true }],
  operations: [],
  functions: [],
  stores: [],
  tools: [],
  launchables: [],
  unlisted: [],
  schemas: [],
  variables: [],
} as unknown as CatalogSnapshot

/** A server that says the rule and its dry runs, and keeps what it was asked. */
const fakeDaive = () => {
  const asked: Array<readonly [string, unknown]> = []
  const client = (tag: string, payload: unknown) => {
    switch (tag) {
      case "WatchAutomations":
        return Stream.concat(Stream.make({ rules: [RULE], firings: [] }), Stream.never)
      case "WatchCatalog":
        return Stream.concat(Stream.make(CATALOG), Stream.never)
      case "ListDryRuns":
        return Effect.succeed(DRY_RUNS)
      case "WatchWouldDos":
        return Stream.concat(
          Stream.make({
            items: [
              {
                id: "run-5#1",
                run: "run-5",
                session: null,
                door: "claude",
                name: "Bash",
                preview: null,
                asked: { input: JSON.stringify({ command: "pnpm test" }), cut: false },
                at: 105,
              },
            ],
            dropped: 0,
          }),
          Stream.never,
        )
      default:
        asked.push([tag, payload])
        return Effect.void
    }
  }
  return { asked, layer: Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]) }
}

const mount = async (fake: ReturnType<typeof fakeDaive>) => {
  const shortcuts: Array<ShortcutSpec> = []
  const host = {
    registerShortcut: (spec: ShortcutSpec) => {
      shortcuts.push(spec)
      return () => shortcuts.splice(shortcuts.indexOf(spec), 1)
    },
    composer: { insert: () => false, focus: () => false, current: () => null },
  } as unknown as AppHost
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider initialValues={[[DaiveClient.runtime.layer as never, fake.layer]]}>
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={host}>
            <DryRunsTab owner="core" rule="review" eventLabel="Commits pushed" />
            <Toaster />
          </HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return { container, shortcuts }
}

const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) =>
    one.textContent?.includes(label),
  )

const click = async (element: HTMLElement | undefined) => {
  await act(async () => element?.click())
  await settle()
}

describe("DryRunsTab", () => {
  it("says what five dry runs add up to, and that it waits for me until I look", async () => {
    const fake = fakeDaive()
    const { container } = await mount(fake)
    const text = container.textContent ?? ""
    expect(text).toContain("Starts on its own, its writes are held")
    expect(text).toContain("5 dry runs to look at. What happens meanwhile is skipped.")
    expect(text).toContain("5 dry runs since")
    expect(text).toContain("2 writes held")
    expect(text).toContain("team/api!5")
    await click(button("Seen"))
    expect(fake.asked).toContainEqual(["SeenDryRuns", { owner: "core", rule: "review", upTo: 105 }])
    expect(container.textContent).toContain("Seen. It starts again at the next “Commits pushed”.")
  })

  it("opens a dry run on what it held, which is looking at it", async () => {
    const fake = fakeDaive()
    const { container } = await mount(fake)
    const row = container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')
    await click(row ?? undefined)
    expect(container.textContent).toContain("Run pnpm test")
    expect(fake.asked).toContainEqual(["SeenDryRuns", { owner: "core", rule: "review", upTo: 105 }])
  })

  it("goes live by the keyboard, asking me first, and Undo makes it a dry run again", async () => {
    const fake = fakeDaive()
    const { shortcuts } = await mount(fake)
    const goLive = shortcuts.find((one) => one.keys.includes("l"))
    expect(goLive).toBeDefined()
    await act(async () => goLive?.run())
    await settle()
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog?.textContent).toContain("Go live: Review my merge requests")
    expect(dialog?.textContent).toContain("The action changed since its last dry run.")
    expect(dialog?.textContent).toContain("Run pnpm test")
    expect(dialog?.textContent).toContain("Claude's writes outside still ask me each time.")
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true }))
    })
    await settle()
    expect(fake.asked).toContainEqual(["AskFirst", { owner: "core", rule: "review" }])
    expect(document.body.textContent).toContain("Live. Its next run writes for real.")
    await click(button("Undo"))
    expect(fake.asked).toContainEqual(["DryRunRule", { owner: "core", rule: "review" }])
  })
})
