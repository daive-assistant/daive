// @vitest-environment happy-dom
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, PubSub, Stream } from "effect"
import { act, type ReactNode, useEffect } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  ChecksMessages,
  literal,
  RunMessages,
  type RunSummary,
  type Text,
  type WorkChange,
  WorkMessages,
  type WorkNode,
} from "../contracts/index.ts"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { componentsCatalogs } from "../ui/index.ts"
import { DaiveClient } from "./client.ts"
import { sdkWebCatalogs } from "./messages.ts"
import { RunTileView } from "./RunTileView.tsx"
import { WorkTree } from "./WorkTree.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** How many times a row of work was drawn, in a commit. */
const drawn = vi.hoisted(() => ({ rows: 0 }))
vi.mock("./WorkRow.tsx", async (original) => {
  const actual = await original<typeof import("./WorkRow.tsx")>()
  return {
    ...actual,
    WorkRow: (props: Parameters<typeof actual.WorkRow>[0]) => {
      // Once per commit that drew it, however many times React called it.
      useEffect(() => {
        drawn.rows += 1
      })
      return actual.WorkRow(props)
    },
  }
})

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  WorkMessages,
  RunMessages,
  ChecksMessages,
]) {
  catalogs.register(catalog)
}

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

/** Mounts `ui` with the words it says, in a registry of atoms of its own. */
const render = async (
  ui: ReactNode,
  initialValues: ReadonlyArray<readonly [never, unknown]> = [],
): Promise<{ readonly container: HTMLElement }> => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider initialValues={initialValues as never}>
        <I18nProvider language="en" registry={catalogs}>
          {ui}
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  return { container }
}

const key = async (element: Element | null, name: string) =>
  act(async () => {
    element?.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }))
  })

/** Lets what was published reach the atoms, and React draw it. */
const settle = () =>
  act(async () => {
    for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 0))
  })

/** A server whose `WatchWork` sends what the test publishes, after what it published before. */
const fakeWork = () => {
  const sent: Array<WorkChange> = []
  const pubsub = Effect.runSync(PubSub.unbounded<WorkChange>())
  const client = (tag: string) =>
    tag === "WatchWork"
      ? Stream.concat(
          Stream.suspend(() => Stream.fromIterable([...sent])),
          Stream.fromPubSub(pubsub),
        )
      : Effect.never
  return {
    initialValues: [
      [
        DaiveClient.runtime.layer as never,
        Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
      ],
    ] as const,
    send: async (change: WorkChange) => {
      sent.push(change)
      await act(async () => {
        Effect.runSync(PubSub.publish(pubsub, change))
      })
      await settle()
    },
  }
}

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

/**
 * A run of 200 nodes: 4 steps, 4 sessions under each, 11 tasks under each session, and 3 more
 * tasks under the first one.
 */
const RUN: ReadonlyArray<WorkNode> = (() => {
  const nodes: Array<WorkNode> = [node("run:r", null, { title: literal("Release the web") })]
  for (let step = 0; step < 4; step++) {
    const stepId = `run:s${step}`
    nodes.push(node(stepId, "run:r", { title: literal(`Step ${step}`), startedAt: step }))
    for (let session = 0; session < 4; session++) {
      const sessionId = `session:${step}-${session}`
      nodes.push(
        node(sessionId, stepId, {
          kind: "session",
          title: literal(`Session ${step}-${session}`),
          state: "working",
          endedAt: null,
          can: ["stop"],
          startedAt: session,
        }),
      )
      const tasks = step === 0 && session === 0 ? 14 : 11
      for (let task = 0; task < tasks; task++) {
        nodes.push(
          node(`task:${step}-${session}/${task}`, sessionId, {
            kind: "shell",
            title: literal(`pnpm test ${task}`),
          }),
        )
      }
    }
  }
  return nodes
})()

const items = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>('[role="treeitem"]'),
]
const focused = () => (document.activeElement as HTMLElement | null)?.dataset.workId
const row = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLElement>(`[data-work-id="${id}"]`)

describe("a tree of work", () => {
  it("opens a run of 200 nodes folded past two levels, and goes through it by keyboard", async () => {
    expect(RUN).toHaveLength(200)
    const { container } = await render(<WorkTree label="Steps" nodes={RUN} />)
    const tree = container.querySelector('[role="tree"]')
    expect(tree?.getAttribute("aria-label")).toBe("Steps")
    // The run open, its steps shown and folded.
    expect(items(container).map((one) => one.dataset.workId)).toEqual([
      "run:r",
      "run:s0",
      "run:s1",
      "run:s2",
      "run:s3",
    ])
    expect(row(container, "run:r")?.getAttribute("aria-expanded")).toBe("true")
    expect(row(container, "run:s0")?.getAttribute("aria-expanded")).toBe("false")
    expect(row(container, "run:s0")?.getAttribute("aria-level")).toBe("2")
    // Tab reaches the first row alone.
    expect(items(container).map((one) => one.tabIndex)).toEqual([0, -1, -1, -1, -1])

    row(container, "run:r")?.focus()
    await key(document.activeElement, "ArrowDown")
    expect(focused()).toBe("run:s0")
    await key(document.activeElement, "ArrowRight")
    expect(row(container, "run:s0")?.getAttribute("aria-expanded")).toBe("true")
    expect(items(container)).toHaveLength(9)
    await key(document.activeElement, "ArrowRight")
    expect(focused()).toBe("session:0-0")
    expect(row(container, "session:0-0")?.tabIndex).toBe(0)
    expect(row(container, "run:r")?.tabIndex).toBe(-1)
    await key(document.activeElement, "ArrowLeft")
    expect(focused()).toBe("run:s0")
    await key(document.activeElement, "ArrowLeft")
    expect(row(container, "run:s0")?.getAttribute("aria-expanded")).toBe("false")
    await key(document.activeElement, "End")
    expect(focused()).toBe("run:s3")
    await key(document.activeElement, "Home")
    expect(focused()).toBe("run:r")
    await key(document.activeElement, "ArrowDown")
    // `*` opens the row and its siblings.
    await key(document.activeElement, "*")
    expect(items(container)).toHaveLength(5 + 16)
    // A letter finds the next row whose name starts with it.
    await key(document.activeElement, "S")
    expect(focused()).toBe("session:0-0")
    await key(document.activeElement, "ArrowUp")
    expect(focused()).toBe("run:s0")
  })

  it("starts folded the nodes it is told to, whatever their level", async () => {
    const { container } = await render(
      <WorkTree label="Steps" nodes={RUN} open={3} folded={(node) => node.id === "run:r"} />,
    )
    expect(row(container, "run:r")?.getAttribute("aria-expanded")).toBe("false")
    expect(items(container)).toHaveLength(1)
  })

  it("opens a row with Enter, and stops one with x twice, saying so", async () => {
    const onSelect = vi.fn()
    const onStop = vi.fn(async (_node: WorkNode): Promise<Text | null> => null)
    const { container } = await render(
      <WorkTree label="Steps" nodes={RUN} open={3} onSelect={onSelect} onStop={onStop} />,
    )
    const session = row(container, "session:1-2")
    expect(session).not.toBeNull()
    session?.focus()
    await key(session, "Enter")
    expect(onSelect).toHaveBeenCalledWith("session:1-2")
    expect(session?.getAttribute("aria-selected")).toBe("false")
    await key(session, "x")
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Press x again to stop Session 1-2",
    )
    expect(onStop).not.toHaveBeenCalled()
    await key(session, "x")
    expect(onStop).toHaveBeenCalledTimes(1)
    expect(onStop.mock.calls[0]?.[0].id).toBe("session:1-2")
    await vi.waitFor(() =>
      expect(container.querySelector('[role="status"]')?.textContent).toBe("Stopped: Session 1-2"),
    )
    // A row that cannot stop takes x as a letter.
    const step = row(container, "run:s1")
    step?.focus()
    await key(step, "x")
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it("reads each row's node from the root's stream, and draws again only the row that moved", async () => {
    const fake = fakeWork()
    const { container } = await render(
      <WorkTree label="Steps" root={{ _tag: "Run", id: "r" }} under="run:r" />,
      fake.initialValues,
    )
    // Read until the server's first reset.
    expect(container.querySelector('[role="tree"]')).toBeNull()
    await fake.send({ reset: true, put: RUN, gone: [] })
    // Under the run: its steps open, their sessions folded.
    expect(items(container).map((one) => one.dataset.workId)).toHaveLength(4 + 16)
    expect(row(container, "run:r")).toBeNull()
    const other = row(container, "session:1-1")
    drawn.rows = 0
    await fake.send({
      reset: false,
      put: [
        node("session:0-0", "run:s0", {
          kind: "session",
          title: literal("Session 0-0"),
          state: "needsMe",
          endedAt: null,
          can: ["stop"],
        }),
      ],
      gone: [],
    })
    expect(drawn.rows).toBe(1)
    expect(row(container, "session:0-0")?.querySelector('[data-state="needsMe"]')).not.toBeNull()
    expect(row(container, "session:1-1")).toBe(other)
    // A node that leaves takes its row; one that comes adds its own, in the order it started.
    drawn.rows = 0
    await fake.send({
      reset: false,
      put: [node("run:s4", "run:r", { title: literal("Step 4"), startedAt: 9 })],
      gone: ["session:3-3"],
    })
    expect(row(container, "session:3-3")).toBeNull()
    expect(items(container).at(-1)?.dataset.workId).toBe("run:s4")
    // The new row, and the row whose children changed: no other.
    expect(drawn.rows).toBe(2)
  })

  it("keeps text from outside as text", async () => {
    const { container } = await render(
      <WorkTree
        label="Steps"
        nodes={[
          node("run:r", null, {
            title: literal('<img src=x onerror="alert(1)"> [click](javascript:alert(1))'),
          }),
        ]}
      />,
    )
    expect(container.querySelector("img")).toBeNull()
    expect(container.querySelector("a")).toBeNull()
    expect(container.textContent).toContain("[click](javascript:alert(1))")
  })
})

const summary = (more: Partial<RunSummary> = {}): RunSummary => ({
  id: "r1",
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
})

describe("a run's tile", () => {
  const view = (run: RunSummary | null | undefined) => (
    <RunTileView
      run={run}
      request={<span>Approve the plan</span>}
      tree={<span>the tree</span>}
      progress={literal("3 of 5 steps done")}
    />
  )

  it("is an article named by its title, with its state", async () => {
    const { container } = await render(view(summary()))
    const article = container.querySelector("article")
    const title = document.getElementById(article?.getAttribute("aria-labelledby") ?? "")
    expect(title?.textContent).toBe("Release the web")
    expect(container.querySelector('[data-state="working"]')).not.toBeNull()
    expect(container.textContent).toContain("the tree")
    expect(container.textContent).not.toContain("Approve the plan")
  })

  it("shows what it asks me instead of the tree, as a status", async () => {
    const { container } = await render(view(summary({ status: "waiting", waitingForMe: true })))
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Approve the plan")
    expect(container.textContent).not.toContain("the tree")
  })

  it("marks what its checks found beside its state, and nothing before they did", async () => {
    const passed = await render(
      view(
        summary({
          status: "succeeded",
          checked: { state: "passed", why: null, current: null, repairAsked: false },
        }),
      ),
    )
    expect(passed.container.querySelector('header [data-check-mark="passed"]')).not.toBeNull()
    const none = await render(view(summary()))
    expect(none.container.querySelector("[data-check-mark]")).toBeNull()
  })

  it("says while it is read, and when Daive knows none", async () => {
    const reading = await render(view(undefined))
    expect(reading.container.querySelector("article")?.getAttribute("aria-busy")).toBe("true")
    const unknown = await render(view(null))
    expect(unknown.container.textContent).toContain("This run is no longer known.")
    expect(unknown.container.textContent).not.toContain("the tree")
  })
})
