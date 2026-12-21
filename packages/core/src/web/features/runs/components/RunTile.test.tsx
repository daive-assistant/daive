// @vitest-environment happy-dom
import { coreCatalogs, literal, type Run, type WorkNode } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { DaiveClient, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, PubSub, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { RunsWebMessages } from "../messages.ts"
import { RunTile } from "./RunTile.tsx"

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

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

/** Lets what was published reach the atoms, and React draw it. */
const settle = () =>
  act(async () => {
    for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 0))
  })

/**
 * A server that sends the run once (`WatchRun`), and the tree of its work (`WatchWork`): what was
 * sent before, then what the test sends.
 */
const fakeDaive = (run: Run, tree: ReadonlyArray<WorkNode>) => {
  const sent: Array<unknown> = [{ reset: true, put: tree, gone: [] }]
  const pubsub = Effect.runSync(PubSub.unbounded<unknown>())
  const client = (tag: string) =>
    tag === "WatchRun"
      ? Stream.concat(Stream.make(run), Stream.never)
      : tag === "WatchWork"
        ? Stream.concat(
            Stream.suspend(() => Stream.fromIterable([...sent])),
            Stream.fromPubSub(pubsub),
          )
        : Effect.never
  return {
    layer: Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
    send: async (change: unknown) => {
      sent.push(change)
      await act(async () => {
        Effect.runSync(PubSub.publish(pubsub, change))
      })
      await settle()
    },
  }
}

const mount = async (fake: ReturnType<typeof fakeDaive>) => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider initialValues={[[DaiveClient.runtime.layer as never, fake.layer]]}>
        <I18nProvider language="en" registry={catalogs}>
          <RunTile run="r" />
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return container
}

/** A run as `WatchRun` sends it: only what the tile reads matters here. */
const run = (more: Partial<Run> = {}): Run =>
  ({
    id: "r",
    subject: { kind: "agent", name: "release" },
    digest: "d",
    label: literal("Release the web"),
    targets: {},
    placement: { workspace: "web", checkout: { _tag: "Main" }, path: "/tmp/web" },
    launchedBy: { _tag: "Me" },
    parent: null,
    paused: false,
    abandoning: false,
    receipt: null,
    sessions: [],
    status: "running",
    waits: [],
    waitingForMe: false,
    readOutside: false,
    result: null,
    produced: [],
    error: null,
    exit: null,
    limit: null,
    usage: null,
    hold: null,
    claims: { folder: null, target: null, claude: false },
    group: null,
    tell: null,
    checked: null,
    now: null,
    createdAt: 1,
    startedAt: 1,
    endedAt: null,
    updatedAt: 1,
    ...more,
  }) as Run

const node = (id: string, parent: string | null, more: Partial<WorkNode> = {}): WorkNode => ({
  id,
  parent,
  kind: "run",
  title: literal(id),
  detail: null,
  state: "done",
  why: null,
  startedAt: 1,
  endedAt: 2,
  progress: null,
  usage: null,
  href: null,
  can: [],
  ...more,
})

/** The tree of a run of 200 nodes: 4 steps, 4 sessions under each, 11 or 14 tasks under each. */
const TREE: ReadonlyArray<WorkNode> = (() => {
  const nodes: Array<WorkNode> = [node("run:r", null, { state: "working", endedAt: null })]
  for (let step = 0; step < 4; step++) {
    nodes.push(node(`run:s${step}`, "run:r", { title: literal(`Step ${step}`), startedAt: step }))
    for (let session = 0; session < 4; session++) {
      const id = `session:${step}-${session}`
      nodes.push(
        node(id, `run:s${step}`, {
          kind: "session",
          title: literal(`Session ${step}-${session}`),
          startedAt: session,
        }),
      )
      for (let task = 0; task < (step === 0 && session === 0 ? 14 : 11); task++) {
        nodes.push(node(`task:${step}-${session}/${task}`, id, { kind: "shell" }))
      }
    }
  }
  return nodes
})()

const ids = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[role="treeitem"]')].map((one) => one.dataset.workId)

describe("a run's tile", () => {
  it("says what the run does now after its title, never in its name", async () => {
    const container = await mount(
      fakeDaive(run({ now: literal("Round 7 · 3 failed") }), [node("run:r", null)]),
    )
    const article = container.querySelector("article")
    expect(article?.textContent).toContain("Release the web")
    expect(article?.textContent).toContain("Round 7 · 3 failed")
    const name = article?.getAttribute("aria-labelledby")
    expect(document.getElementById(name ?? "")?.textContent).toBe("Release the web")
  })

  it("opens a run of 200 nodes folded, without the run itself, and goes through it by keyboard", async () => {
    expect(TREE).toHaveLength(200)
    const container = await mount(fakeDaive(run(), TREE))
    const article = container.querySelector("article")
    expect(article?.textContent).toContain("Release the web")
    // Its steps open, their sessions folded: 20 rows of 199.
    expect(ids(container)).toHaveLength(20)
    expect(ids(container).slice(0, 2)).toEqual(["run:s0", "session:0-0"])
    expect(container.querySelector('[data-work-id="run:r"]')).toBeNull()
    expect(
      container.querySelector('[data-work-id="session:0-0"]')?.getAttribute("aria-expanded"),
    ).toBe("false")
    // How far it went, for a tile too short for the tree.
    expect(article?.textContent).toContain("4 of 4 steps done")

    const first = container.querySelector<HTMLElement>('[data-work-id="run:s0"]')
    first?.focus()
    const press = async (key: string) =>
      act(async () => {
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
      })
    await press("ArrowDown")
    await press("ArrowRight")
    expect(ids(container)).toHaveLength(20 + 14)
    await press("ArrowRight")
    expect((document.activeElement as HTMLElement | null)?.dataset.workId).toBe("task:0-0/0")
    await press("End")
    expect((document.activeElement as HTMLElement | null)?.dataset.workId).toBe("session:3-3")
  })

  it("changes only the row whose node changed", async () => {
    const fake = fakeDaive(run(), TREE)
    const container = await mount(fake)
    const other = container.querySelector('[data-work-id="session:1-1"]')
    const changed = container.querySelector('[data-work-id="session:0-0"]')
    expect(changed?.querySelector('[data-state="done"]')).not.toBeNull()
    await fake.send({
      reset: false,
      put: [
        node("session:0-0", "run:s0", {
          kind: "session",
          title: literal("Session 0-0"),
          state: "failed",
        }),
      ],
      gone: [],
    })
    expect(container.querySelector('[data-work-id="session:1-1"]')).toBe(other)
    expect(
      container
        .querySelector('[data-work-id="session:0-0"]')
        ?.querySelector('[data-state="failed"]'),
    ).not.toBeNull()
  })
})
