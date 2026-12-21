// @vitest-environment happy-dom
import { coreCatalogs, type GateRun, type QueueView } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, DaiveClient, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueueBlock } from "./components/QueueBlock.tsx"
import { RunsWebMessages } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  RunsWebMessages,
]) {
  catalogs.register(catalog)
}

/** A host that does nothing: the block draws none of its parts. */
const quietHost: AppHost = {
  ActionsMenu: () => null,
  NextStepButton: () => null,
  TargetChip: () => null,
  WhatRanHere: () => null,
  ActivityBadge: () => null,
  TargetLinks: () => null,
  RecentRuns: () => null,
  launch: () => undefined,
  SessionLink: () => null,
  SessionConversation: () => null,
  SessionTile: () => null,
  RunTile: () => null,
  SessionClash: () => null,
  CloseSessionDialog: () => null,
  toast: () => undefined,
  registerShortcut: () => () => undefined,
  composer: { insert: () => false, focus: () => false, current: () => null },
}

const roots = new Set<Root>()
afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

/** Lets the streams reach the atoms, and React draw them. */
const settle = () =>
  act(async () => {
    for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 0))
  })

/**
 * The block on a fake server whose `Watch…` streams send what `watched` holds by tag, then stay
 * open; every other call (a move) never answers.
 */
const mount = async (watched: Readonly<Record<string, unknown>>) => {
  const client = (tag: string) =>
    tag.startsWith("Watch")
      ? Stream.concat(tag in watched ? Stream.make(watched[tag]) : Stream.empty, Stream.never)
      : Effect.never
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={
          [
            [
              DaiveClient.runtime.layer,
              Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
            ],
          ] as never
        }
      >
        <I18nProvider language="en" registry={catalogs}>
          <HostContext value={quietHost}>
            <QueueBlock />
          </HostContext>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return container
}

const MINUTE = 60_000

const run = (id: string, rank: number, more: Partial<GateRun> = {}): GateRun => ({
  id,
  parent: null,
  kind: "agent",
  subject: "agent:review",
  status: "queued",
  createdAt: Date.now() - MINUTE,
  startedAt: null,
  updatedAt: Date.now() - MINUTE,
  alone: false,
  claims: { folder: null, target: null, claude: false },
  hold: {
    since: Date.now() - MINUTE,
    rank,
    notBefore: null,
    approval: false,
    tries: 0,
    note: null,
    changes: [],
  },
  ...more,
})

/** One place, ten minutes a run: `w` works, then a, b and c in their turn. */
const busy = (): QueueView => ({
  state: {
    runs: [
      run("w", 0, { status: "running", startedAt: Date.now(), hold: null }),
      run("a", 1),
      run("b", 2),
      run("c", 3),
    ],
    kinds: ["agent"],
    limits: {
      atOnce: 1,
      aloneAtOnce: 1,
      paused: false,
      alonePaused: false,
      quotaUntil: null,
      quotaYield: null,
    },
  },
  typicalMs: { "agent:review": 10 * MINUTE },
  ready: true,
})

const mounted = async () => {
  const container = await mount({ WatchRuns: [], WatchQueue: busy() })
  const upNext = () => {
    const list = container.querySelector<HTMLElement>('ul[aria-label="Up next"]')
    assert.isNotNull(list)
    return list as HTMLElement
  }
  return {
    container,
    upNext,
    order: () =>
      [...upNext().querySelectorAll("[data-list-key]")].map((row) =>
        row.getAttribute("data-list-key"),
      ),
    row: (id: string) => upNext().querySelector<HTMLElement>(`[data-list-key="${id}"]`),
    handle: (id: string) => upNext().querySelector<HTMLElement>(`[data-sort-handle="${id}"]`),
    shift: (id: string) =>
      upNext().querySelector(`[data-list-key="${id}"] [data-shift]`)?.getAttribute("data-shift") ??
      null,
    said: () => container.querySelector("[data-sort-said]")?.textContent ?? "",
  }
}

const press = (element: HTMLElement | null, key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    assert.isNotNull(element)
    ;(element as HTMLElement).focus()
    ;(element as HTMLElement).dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
    )
  })

describe("Up next, with the keys alone", () => {
  it("moves a line with Alt and an arrow, and marks the times that changed", async () => {
    const queue = await mounted()
    assert.deepStrictEqual(queue.order(), ["a", "b", "c"])
    assert.isNull(queue.shift("c"))
    await press(queue.row("c"), "ArrowUp", { altKey: true })
    assert.deepStrictEqual(queue.order(), ["a", "c", "b"])
    assert.strictEqual(queue.shift("c"), "sooner")
    assert.strictEqual(queue.shift("b"), "later")
    assert.isNull(queue.shift("a"))
    assert.include(queue.row("c")?.textContent ?? "", "sooner")
    assert.match(queue.said(), /Position 2 of 3, starts around/)
  })

  it("plays the times again while a line is lifted, and Escape puts everything back", async () => {
    const queue = await mounted()
    await press(queue.handle("a"), " ")
    await press(queue.handle("a"), "ArrowDown")
    await press(queue.handle("a"), "ArrowDown")
    assert.deepStrictEqual(queue.order(), ["b", "c", "a"])
    assert.strictEqual(queue.shift("a"), "later")
    assert.strictEqual(queue.shift("b"), "sooner")
    assert.strictEqual(queue.shift("c"), "sooner")
    assert.match(queue.said(), /Position 3 of 3, starts around/)

    await press(queue.handle("a"), "Escape")
    assert.deepStrictEqual(queue.order(), ["a", "b", "c"])
    assert.isNull(queue.shift("a"))
    assert.isNull(queue.shift("b"))
    assert.match(queue.said(), /Cancelled/)
  })
})
