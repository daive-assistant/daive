// @vitest-environment happy-dom
import {
  type CatalogSnapshot,
  coreCatalogs,
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type Launchable,
  type LaunchRequest,
  literal,
  Refused,
  type Reuse,
  type Run,
  type TargetLookup,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { DaiveClient, type LaunchInput, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, Stream } from "effect"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { LaunchButton } from "./components/LaunchButton.tsx"
import { LaunchHost } from "./components/LaunchDialog.tsx"
import { LaunchNow } from "./components/LaunchNow.tsx"
import { closeLaunch, launchNow, useLaunchInput, usePendingLaunches } from "./data/launchStore.ts"
import { CatalogWebMessages } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  CatalogWebMessages,
]) {
  catalogs.register(catalog)
}

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  closeLaunch()
  document.body.innerHTML = ""
})

const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 0))
  })

/** An action on a workspace that asks one value: a step's trial, as a plugin's bench launches it. */
const trial: Launchable = {
  subject: { kind: "probe", name: "trial" },
  digest: "d",
  label: literal("Trial"),
  description: literal(""),
  inputs: [{ name: "goal", type: "string", label: literal("Goal") }],
  outputs: [],
  bindings: [{ kind: WORKSPACE_KIND }],
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
}

const catalog: CatalogSnapshot = {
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
  actionKinds: [{ kind: "probe", plugin: "probe", label: literal("Probe") }],
  operations: [],
  functions: [],
  stores: [],
  tools: [],
  launchables: [trial],
  unlisted: [],
  schemas: [],
  variables: [],
}

const api: Workspace = {
  id: "api",
  name: "api",
  path: "/tmp/api",
  kind: "git",
  remote: null,
  defaultBranch: "main",
  available: true,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
}

const target = { kind: WORKSPACE_KIND, id: "api" }

const found: TargetLookup = {
  _tag: "Found",
  snapshot: {
    ref: target,
    label: "api",
    title: "api",
    url: null,
    href: null,
    stages: [],
    name: "api",
    branch: null,
    values: {},
    workspace: { _tag: "Found", workspace: "api" },
    readAt: 0,
  },
} as unknown as TargetLookup

/** The runs `reuse` names, as `WatchRun` sends them: only their label matters here. */
const runs: Readonly<Record<string, Run>> = {
  before: { id: "before", label: literal("Review, then fix") } as unknown as Run,
}

/** What the dialog would show: the input `Host.launch` opened it with. */
const Opened = () => {
  const input = useLaunchInput()
  const pending = usePendingLaunches()
  return (
    <>
      {pending.map((one) => (
        <LaunchNow key={one.id} pending={one} />
      ))}
      <output data-testid="opened">{input === null ? "" : JSON.stringify(input)}</output>
    </>
  )
}

/** The button on a fake server that keeps every `Launch`, and answers it with a queued run. */
const mount = async (
  input: LaunchInput,
  launched: Array<LaunchRequest>,
  refusal?: Refused,
  shown: ReactNode = <Opened />,
) => {
  const client = (tag: string, payload: unknown) => {
    switch (tag) {
      case "WatchCatalog":
        return Stream.concat(Stream.make(catalog), Stream.never)
      case "WatchWorkspaces":
        return Stream.concat(Stream.make([api]), Stream.never)
      case "WatchRun": {
        const run = runs[(payload as { id: string }).id]
        return run === undefined ? Stream.never : Stream.concat(Stream.make(run), Stream.never)
      }
      case "ListTargets":
        return Effect.succeed([found])
      case "Launch":
        launched.push((payload as { request: LaunchRequest }).request)
        if (refusal !== undefined) return Effect.fail(refusal)
        return Effect.succeed({ run: { id: "new", status: "queued" } })
      default:
        return tag.startsWith("Watch") ? Stream.never : Effect.succeed([])
    }
  }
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
          <LaunchButton input={input} label={literal("Run to here")} shortcut="mod+enter" />
          {shown}
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return container
}

const click = async (container: HTMLElement) => {
  const button = [...container.querySelectorAll("button")].find((one) =>
    one.textContent?.includes("Run to here"),
  )
  expect(button).toBeDefined()
  await act(async () => button?.click())
  await settle()
}

const reuse: Reuse = { run: "before", adopt: {}, until: "fix", items: 1 }

describe("Host.LaunchButton", () => {
  it("launches at once when the plan needs nothing, with what it keeps", async () => {
    const launched: Array<LaunchRequest> = []
    const container = await mount(
      {
        targets: [target],
        subject: trial.subject,
        prefill: { inputs: { goal: "green" } },
        after: "stay",
        reuse,
      },
      launched,
    )
    await click(container)
    expect(launched).toHaveLength(1)
    expect(launched[0]).toMatchObject({
      subject: trial.subject,
      inputs: { goal: "green" },
      reuse,
    })
    expect(container.querySelector('[data-testid="opened"]')?.textContent).toBe("")
  })

  it("tells the caller the run it launched, for a page that tries an action in place", async () => {
    const told: Array<string> = []
    const container = await mount(
      {
        targets: [target],
        subject: trial.subject,
        prefill: { inputs: { goal: "green" } },
        after: "stay",
        onLaunched: (run) => told.push(run),
      },
      [],
    )
    expect(told).toEqual([])
    await click(container)
    expect(told).toEqual(["new"])
  })

  it("opens the launch dialog on the same input when something is missing", async () => {
    const launched: Array<LaunchRequest> = []
    const input: LaunchInput = { targets: [target], subject: trial.subject, after: "stay" }
    const container = await mount(input, launched)
    await click(container)
    expect(launched).toEqual([])
    expect(container.querySelector('[data-testid="opened"]')?.textContent).toBe(
      JSON.stringify(input),
    )
  })

  it("says on what it launches and what is kept", async () => {
    const container = await mount({ targets: [target], subject: trial.subject, reuse }, [])
    expect(container.querySelector('[data-testid="launch-button-says"]')?.textContent).toBe(
      "api · Keeps the steps of “Review, then fix” · First item of each list",
    )
  })
})

describe("Host.launchNow", () => {
  const idle: LaunchInput = { targets: [], subject: trial.subject }
  const input = {
    targets: [target],
    subject: trial.subject,
    prefill: { inputs: { goal: "green" } },
  }
  const opened = (container: HTMLElement) =>
    container.querySelector('[data-testid="opened"]')?.textContent

  it("launches once, without the dialog, and says which run", async () => {
    const launched: Array<LaunchRequest> = []
    const container = await mount(idle, launched)
    const reading = { reason: "refresh", force: true } as const
    const outcome = launchNow({ ...input, reading })
    await settle()
    expect(await outcome).toEqual({ _tag: "Launched", run: "new" })
    expect(launched).toHaveLength(1)
    expect(launched[0]).toMatchObject({ inputs: { goal: "green" }, reading })
    expect(opened(container)).toBe("")
  })

  it("gives the refusal of the server back, for the page to say it", async () => {
    await mount(idle, [], new Refused({ message: literal("Not now") }))
    const outcome = launchNow(input)
    await settle()
    expect(await outcome).toEqual({ _tag: "Refused", message: literal("Not now") })
  })

  it("asks what is missing in the dialog; closed, nothing was launched", async () => {
    const launched: Array<LaunchRequest> = []
    const container = await mount(idle, launched)
    const outcome = launchNow({ ...input, prefill: {} })
    await settle()
    expect(opened(container)).toContain("trial")
    await act(async () => closeLaunch())
    expect(await outcome).toEqual({ _tag: "NotLaunched" })
    expect(launched).toEqual([])
  })

  it("says which run the dialog launched, once I gave what was missing", async () => {
    const launched: Array<LaunchRequest> = []
    await mount(idle, launched, undefined, <LaunchHost />)
    const reading = { reason: "open", force: false } as const
    const outcome = launchNow({ ...input, prefill: {}, reading })
    await settle()
    const goal = document.querySelector<HTMLInputElement>('[role="dialog"] input')
    const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    await act(async () => {
      write?.call(goal, "green")
      goal?.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await settle()
    const launch = [...document.querySelectorAll("[role='dialog'] button")].find((one) =>
      one.textContent?.startsWith("Launch"),
    ) as HTMLButtonElement | undefined
    await act(async () => launch?.click())
    await settle()
    expect(await outcome).toEqual({ _tag: "Launched", run: "new" })
    expect(launched).toMatchObject([{ inputs: { goal: "green" }, reading }])
  })

  it("launches nothing and opens nothing when it may not ask", async () => {
    const launched: Array<LaunchRequest> = []
    const container = await mount(idle, launched)
    const outcome = launchNow({ ...input, prefill: {}, ask: false })
    await settle()
    expect(await outcome).toEqual({ _tag: "NotLaunched" })
    expect(opened(container)).toBe("")
    expect(launched).toEqual([])
  })
})
