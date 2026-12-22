// @vitest-environment happy-dom
import { coreCatalogs, literal, type RunSummary } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { DaiveClient, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, PubSub, Stream } from "effect"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { RunsWebMessages } from "../messages.ts"
import { CallAsks, LaunchedRuns } from "./RunCard.tsx"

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

const settle = () =>
  act(async () => {
    for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 0))
  })

const run = (id: string, more: Partial<RunSummary> = {}): RunSummary => ({
  id,
  subject: { kind: "script", name: "ready-for-review" },
  digest: "d",
  label: literal("Ready for review"),
  targets: { target: [{ kind: "gitlab.merge_request", id: "team/api!43", label: "api!43" }] },
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/tmp/api" },
  launchedBy: { _tag: "Session", session: "s1", toolUse: "card-1", by: "claude" },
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
  tell: "wake",
  checked: null,
  now: null,
  createdAt: 1,
  startedAt: 1,
  endedAt: null,
  updatedAt: 1,
  ...more,
})

/** A server whose `WatchRuns` sends the runs, then what the test sends. */
const fakeDaive = (runs: ReadonlyArray<RunSummary>) => {
  const pubsub = Effect.runSync(PubSub.unbounded<ReadonlyArray<RunSummary>>())
  const client = (tag: string) =>
    tag === "WatchRuns"
      ? Stream.concat(Stream.make(runs), Stream.fromPubSub(pubsub))
      : tag === "WatchRun"
        ? Stream.never
        : Effect.never
  return {
    layer: Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
    send: async (next: ReadonlyArray<RunSummary>) => {
      await act(async () => {
        Effect.runSync(PubSub.publish(pubsub, next))
      })
      await settle()
    },
  }
}

const mount = (
  fake: ReturnType<typeof fakeDaive>,
  props: { readonly launched: boolean; readonly fallback?: ReactNode },
) =>
  render(
    fake,
    <LaunchedRuns
      session="s1"
      card="card-1"
      label={literal("Ready for review")}
      launched={props.launched}
      fallback={props.fallback ?? <p>the draft</p>}
    />,
  )

const render = async (fake: ReturnType<typeof fakeDaive>, shown: ReactNode) => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider initialValues={[[DaiveClient.runtime.layer as never, fake.layer]]}>
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={{ launch: () => undefined, composer: {} } as never}>
            {shown}
          </HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return container
}

describe("the card of Claude's launch, once it launched", () => {
  it("shows the draft while nothing of the card runs", async () => {
    const container = await mount(
      fakeDaive([
        run("other", {
          launchedBy: { _tag: "Session", session: "s1", toolUse: "card-2", by: "claude" },
        }),
      ]),
      { launched: false },
    )
    expect(container.textContent).toContain("the draft")
    expect(container.querySelector('[data-testid="run-card"]')).toBeNull()
  })

  it("takes the draft's place, and follows the run through its states", async () => {
    const fake = fakeDaive([run("r1", { status: "queued", startedAt: null })])
    const container = await mount(fake, { launched: false })
    const card = () => container.querySelector('[data-testid="run-card"]')
    expect(container.textContent).not.toContain("the draft")
    expect(card()?.textContent).toContain("Held")
    expect(card()?.textContent).toContain("api!43")
    expect(card()?.querySelector('a[href$="/runs/r1"]')).not.toBeNull()

    await fake.send([run("r1")])
    expect(card()?.textContent).toContain("Working")
    expect(card()?.textContent).toContain("Stop")

    await fake.send([
      run("r1", {
        status: "waiting",
        waitingForMe: true,
        waits: [
          {
            _tag: "Confirm",
            id: "w1",
            since: 1,
            preview: {
              operation: "gitlab.add_reviewers",
              label: literal("Add reviewers to team/api!43"),
              target: null,
              text: null,
              facts: [],
            },
            allow: null,
            deny: null,
          },
        ],
      }),
    ])
    expect(card()?.textContent).toContain("Needs me")
    // The write is answered in place.
    expect(card()?.querySelector('[data-testid="run-confirm"]')?.textContent).toContain(
      "Add reviewers to team/api!43",
    )

    await fake.send([run("r1", { status: "succeeded", endedAt: 4001, tell: "told" })])
    expect(card()?.textContent).toContain("Done")
    expect(card()?.textContent).toContain("Claude has read it")
    expect(card()?.querySelector('[data-testid="run-confirm"]')).toBeNull()

    await fake.send([
      run("r1", { status: "failed", endedAt: 4001, tell: "wake", error: literal("No such MR.") }),
    ])
    expect(card()?.textContent).toContain("Failed")
    expect(card()?.textContent).toContain("No such MR.")
    expect(card()?.textContent).toContain("Launch again")
    expect(card()?.textContent).toContain("Claude will be told")

    await fake.send([
      run("r1", { status: "interrupted", error: literal("Daive restarted while it worked.") }),
    ])
    expect(card()?.textContent).toContain("Daive restarted while it worked.")
    expect(card()?.textContent).toContain("Resume")

    await fake.send([run("r1", { status: "cancelled", endedAt: 2 })])
    expect(card()?.textContent).toContain("Stopped")
  })

  it("unfolds the conversation of a run that has one only when I ask", async () => {
    const container = await mount(fakeDaive([run("r1", { sessions: ["s-ask"] })]), {
      launched: true,
    })
    const toggle = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Show its conversation",
    )
    expect(toggle?.getAttribute("aria-expanded")).toBe("false")
  })

  it("says a batch's states in one line, and folds what is done past six", async () => {
    const runs = [
      ...Array.from({ length: 7 }, (_, n) =>
        run(`d${n}`, { status: "succeeded", endedAt: 2, createdAt: n }),
      ),
      run("w", { status: "waiting", waitingForMe: true, createdAt: 10 }),
    ]
    const container = await mount(fakeDaive(runs), { launched: true })
    const card = container.querySelector('[data-testid="run-card"]')
    expect(card?.textContent).toContain("Ready for review · 8 runs")
    expect(card?.textContent).toContain("1 needs me · 7 done")
    expect(card?.querySelectorAll("li")).toHaveLength(1)
  })

  it("says a launched card's runs are no longer kept, after a moment", async () => {
    const container = await mount(fakeDaive([]), { launched: true })
    expect(container.querySelector('[role="status"]')).not.toBeNull()
    await act(async () => new Promise((done) => setTimeout(done, 3_100)))
    expect(container.textContent).toContain("This run is no longer kept.")
    expect(container.textContent).toContain("Ready for review")
  })
})

describe("what the run of a tool's call asks of me", () => {
  const byTool = {
    _tag: "Session",
    session: "s1",
    toolUse: "card-1",
    by: "claude",
    tool: "mcp-tools.label",
  } as const
  const asks: Partial<RunSummary> = {
    launchedBy: byTool,
    status: "waiting",
    waitingForMe: true,
    waits: [
      {
        _tag: "Confirm",
        id: "confirm:1",
        since: 1,
        preview: {
          operation: "gitlab.add_labels",
          label: literal("Add labels"),
          target: null,
          text: "ready",
          facts: [],
        },
        allow: null,
        deny: null,
      },
    ],
  }

  it("shows under the call while it asks, and goes once answered", async () => {
    const fake = fakeDaive([run("r1", asks)])
    const container = await render(fake, <CallAsks session="s1" call="card-1" />)
    const card = () => container.querySelector('[data-testid="run-card"]')
    expect(card()?.textContent).toContain("Add labels")
    await fake.send([run("r1", { launchedBy: byTool })])
    expect(card()).toBeNull()
  })

  it("leaves Claude's launch card alone: its runs show in that card", async () => {
    const { launchedBy: _, ...asking } = asks
    const container = await render(
      fakeDaive([run("r1", asking)]),
      <CallAsks session="s1" call="card-1" />,
    )
    expect(container.querySelector('[data-testid="run-card"]')).toBeNull()
  })
})
