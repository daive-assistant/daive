// @vitest-environment happy-dom
import type { MyScript } from "@daive/plugin-scripts/shared"
import type {
  CompiledCode,
  FormAnswer,
  Refreshing,
  TemplateFile,
} from "@daive/plugin-templates/shared"
import { coreCatalogs, literal } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import {
  type AppHost,
  DaiveClient,
  HostContext,
  type LaunchNowInput,
  type LaunchOutcome,
  sdkWebCatalogs,
} from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, Stream, SubscriptionRef } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PagesMessages } from "../src/messages.ts"
import type { PageDocument } from "../src/shared/page.ts"
import { OpenedView } from "../src/web/components/OpenedView.tsx"

/** How the view answers and asks for its data, in place of a frame, and what it was last shown. */
const frame = vi.hoisted(() => ({
  answer: null as ((answer: FormAnswer, mine: boolean) => void) | null,
  data: null as unknown,
  refresh: undefined as Refreshing | undefined,
  ask: undefined as ((force: boolean, mine: boolean) => void) | undefined,
  /** Each data the view was shown, with whether it was being read again. */
  shown: [] as Array<readonly [unknown, boolean | undefined]>,
}))
vi.mock("@daive/plugin-templates/web", () => ({
  TemplateFrame: (props: {
    onAnswer: typeof frame.answer
    data: unknown
    refresh?: Refreshing
    onRefresh?: typeof frame.ask
  }) => {
    frame.answer = props.onAnswer
    frame.data = props.data
    frame.refresh = props.refresh
    frame.ask = props.onRefresh
    frame.shown.push([props.data, props.refresh?.refreshing])
    return <div data-testid="view" />
  },
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const one of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, PagesMessages]) {
  catalogs.register(one)
}

const roots = new Set<Root>()
afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const FORM: TemplateFile = {
  version: 1,
  label: "Form",
  description: "",
  inputs: [],
  outputs: [{ name: "note", type: "string", label: literal("Note"), description: "" }],
}
const { outputs: _, ...BOARD } = FORM
const SCRIPT = {
  name: "send",
  label: literal("Send"),
  description: "",
  inputs: [{ name: "note", type: "string", label: literal("Note") }],
  outputs: [{ name: "said", type: "string", label: literal("Said"), description: "" }],
  bindings: [],
  writes: [],
  issues: [],
  approved: true,
  digest: "d",
} as unknown as MyScript
const PAGE: PageDocument = {
  version: 1,
  title: "Send",
  description: "",
  view: "form",
  script: "send",
}
const CODE: CompiledCode = { js: "", css: "", jsHash: "", cssHash: "" }
const TARGET = { kind: "gitlab.merge_request", id: "team/api!42" }

const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 0))
  })

const open = async (
  over: Partial<Parameters<typeof OpenedView>[0]> = {},
  run: object = { status: "running", outputs: {}, error: null },
  outcome: LaunchOutcome | ((launch: number) => LaunchOutcome) = {
    _tag: "Launched",
    run: "run-1",
  },
  watch?: (id: string) => Stream.Stream<object>,
) => {
  const launched: Array<LaunchNowInput> = []
  const host = {
    launchNow: async (input: LaunchNowInput) => {
      launched.push(input)
      await new Promise((done) => setTimeout(done, 0))
      return typeof outcome === "function" ? outcome(launched.length) : outcome
    },
    RunWaits: () => null,
    composer: { insert: () => false, focus: () => false, current: () => null },
  } as unknown as AppHost
  const core = (tag: string, payload: { readonly id: string }) =>
    tag === "WatchRun"
      ? (watch?.(payload.id) ??
        Stream.concat(Stream.make({ id: "run-1", waits: [], ...run }), Stream.never))
      : tag.startsWith("Watch")
        ? Stream.never
        : Effect.never
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={[
          [DaiveClient.runtime.layer as never, Layer.succeed(DaiveClient, core as never)],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={host}>
            <OpenedView
              title="Send"
              document={PAGE}
              view={FORM}
              code={CODE}
              script={SCRIPT}
              scripts={[SCRIPT]}
              inputs={{}}
              target={null}
              {...over}
            />
          </HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return launched
}
const send = async (answer: FormAnswer, mine = true) => {
  await act(async () => frame.answer?.(answer, mine))
  await settle()
}
const said = () => document.body.textContent ?? ""
const NOTE: FormAnswer = { _tag: "Outputs", outputs: { note: "Hi" } } as unknown as FormAnswer

describe("the form of a page", () => {
  it("launches its script with my answers, once, the form staying there", async () => {
    const launched = await open()
    expect(launched).toEqual([])
    await act(async () => {
      frame.answer?.(NOTE, true)
      frame.answer?.(NOTE, true)
    })
    await settle()
    expect(launched).toEqual([
      {
        targets: [],
        subject: { kind: "script", name: "send" },
        prefill: { inputs: { note: "Hi" } },
        ask: true,
      },
    ])
    expect(document.querySelector("[data-testid=view]")).not.toBeNull()
    // Its run still goes: no second one beside it.
    await send(NOTE)
    expect(launched).toHaveLength(1)
    expect(said()).toContain("My last answers are still being worked on")
  })

  it("launches nothing from an answer the view gives by itself", async () => {
    const launched = await open()
    await send(NOTE, false)
    expect(launched).toEqual([])
    expect(said()).toContain("nothing was launched")
  })

  it("launches nothing from an answer of another type, nor from an error", async () => {
    const launched = await open()
    await send({ _tag: "Outputs", outputs: { note: { a: 1 } } } as unknown as FormAnswer)
    expect(said()).toContain("My answers do not fit")
    await send({ _tag: "Outputs", outputs: {} } as unknown as FormAnswer)
    await send({ _tag: "Error", error: { message: "Not today" } } as unknown as FormAnswer)
    expect(said()).toContain("Not today")
    expect(launched).toEqual([])
  })

  it("shows what the script gave, or why it failed, and what a launch is refused for", async () => {
    await open({}, { status: "succeeded", outputs: { said: "All told" }, error: null })
    await send(NOTE)
    expect(said()).toContain("All told")
    document.body.innerHTML = ""
    await open({}, { status: "failed", outputs: {}, error: literal("Too long") })
    await send(NOTE)
    expect(said()).toContain("The script failed.")
    expect(said()).toContain("Too long")
    document.body.innerHTML = ""
    await open({}, {}, { _tag: "Refused", message: literal("Not now") })
    await send(NOTE)
    expect(said()).toContain("Not now")
  })

  it("launches on the target when the script plugs onto its kind, else on nothing", async () => {
    const bound = { ...SCRIPT, bindings: [{ kind: TARGET.kind }] } as MyScript
    const page = { ...PAGE, target: TARGET.kind }
    const on = await open({ document: page, script: bound, target: TARGET })
    await send(NOTE)
    expect(on[0]?.targets).toEqual([TARGET])
    const off = await open({ document: page, target: TARGET })
    await send(NOTE)
    expect(off[0]?.targets).toEqual([])
  })
})

describe("a page that only shows", () => {
  const reads = { ...SCRIPT, inputs: [] } as MyScript

  it("reads its data as it opens, once, without a dialog, by a script I approved", async () => {
    const run = { status: "succeeded", outputs: { said: "42" }, error: null }
    const launched = await open({ view: BOARD, script: reads }, run)
    expect(launched.map((one) => one.ask)).toEqual([false])
    expect(frame.data).toEqual({ said: "42" })
  })

  it("runs nothing by itself when I have not approved the script", async () => {
    const launched = await open({ view: BOARD, script: { ...reads, approved: false } })
    expect(launched).toEqual([])
    expect(said()).toContain("I have not approved it")
    const button = [...document.querySelectorAll("button")].find((one) =>
      one.textContent?.includes("Read the data"),
    )
    await act(async () => button?.click())
    await settle()
    expect(launched).toHaveLength(1)
  })
})

describe("a view that has its data read again", () => {
  const reads = { ...SCRIPT, inputs: [] } as MyScript
  const going = { status: "running", outputs: {}, error: null, waits: [], endedAt: null }

  /** The page opened and read once (`said: "1"`): each launch is a run `run-<n>` that `end` ends. */
  const opened = async (
    over: Partial<Parameters<typeof OpenedView>[0]> = {},
    outcome?: (launch: number) => LaunchOutcome,
  ) => {
    const runs = new Map<string, SubscriptionRef.SubscriptionRef<object>>()
    const runOf = (id: string) => {
      const run = runs.get(id) ?? Effect.runSync(SubscriptionRef.make<object>({ ...going, id }))
      runs.set(id, run)
      return run
    }
    const launched = await open(
      { view: BOARD, script: reads, ...over },
      {},
      outcome ?? ((launch) => ({ _tag: "Launched", run: `run-${launch}` })),
      (id) => SubscriptionRef.changes(runOf(id)),
    )
    const end = async (id: string, how: object) => {
      const run = { ...going, id, ...how }
      await act(async () => Effect.runSync(SubscriptionRef.set(runOf(id), run)))
      await settle()
    }
    await end("run-1", { status: "succeeded", outputs: { said: "1" }, endedAt: 100 })
    return { launched, end }
  }
  const ask = async (force = false, mine = true) => {
    await act(async () => frame.ask?.(force, mine))
    await settle()
  }
  const see = async (state: "visible" | "hidden") => {
    await act(async () => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(state)
      document.dispatchEvent(new Event("visibilitychange"))
    })
    await settle()
  }
  afterEach(() => vi.restoreAllMocks())

  it("runs the script again, the old data staying until the new one takes its place", async () => {
    const { launched, end } = await opened()
    expect(frame.refresh).toEqual({ refreshing: false, at: 100, error: null })
    await ask(true)
    expect(launched.map((one) => one.reading)).toEqual([
      { reason: "open", force: false },
      { reason: "refresh", force: true },
    ])
    expect(frame.data).toEqual({ said: "1" })
    expect(frame.refresh?.refreshing).toBe(true)
    frame.shown.length = 0
    await end("run-2", { status: "succeeded", outputs: { said: "2" }, endedAt: 200 })
    expect(frame.data).toEqual({ said: "2" })
    expect(frame.refresh).toEqual({ refreshing: false, at: 200, error: null })
    // Never the old data as if it was the new one.
    expect(frame.shown).not.toContainEqual([{ said: "1" }, false])
  })

  it("launches nothing more while a run goes, whoever asks", async () => {
    const { launched, end } = await opened()
    await act(async () => {
      frame.ask?.(false, true)
      frame.ask?.(true, true)
    })
    await settle()
    await ask(true)
    await ask(false, false)
    expect(launched).toHaveLength(2)
    await end("run-2", { status: "succeeded", outputs: { said: "2" }, endedAt: 200 })
    await ask()
    expect(launched).toHaveLength(3)
  })

  it("keeps the data and says why when the run fails, until the next one", async () => {
    const { end } = await opened()
    await ask()
    await end("run-2", { status: "failed", error: literal("Slack did not answer"), endedAt: 200 })
    expect(frame.data).toEqual({ said: "1" })
    expect(frame.refresh).toEqual({ refreshing: false, at: 100, error: "Slack did not answer" })
    await ask()
    expect(frame.refresh).toEqual({ refreshing: true, at: 100, error: null })
    await end("run-3", { status: "succeeded", outputs: { said: "3" }, endedAt: 300 })
    expect(frame.data).toEqual({ said: "3" })
    expect(frame.refresh?.error).toBeNull()
  })

  it("keeps the data and says why when the launch is refused, or lacks something", async () => {
    const outcomes: ReadonlyArray<LaunchOutcome> = [
      { _tag: "Launched", run: "run-1" },
      { _tag: "Refused", message: literal("Not now") },
      { _tag: "NotLaunched" },
    ]
    await opened({}, (launch) => outcomes[launch - 1] ?? { _tag: "NotLaunched" })
    await ask()
    expect(frame.data).toEqual({ said: "1" })
    expect(frame.refresh).toEqual({ refreshing: false, at: 100, error: "Not now" })
    await ask(false, false)
    expect(frame.refresh?.error).toContain("its script lacks something")
  })

  it("asks me nothing when it asks by itself", async () => {
    const { launched, end } = await opened()
    await ask(false, false)
    await end("run-2", { status: "succeeded", outputs: { said: "2" }, endedAt: 200 })
    await ask(false, true)
    expect(launched.map((one) => one.ask)).toEqual([false, false, true])
  })

  it("never starts a script I have not approved, even by a click in the view", async () => {
    const { launched, end } = await opened({ script: { ...reads, approved: false } })
    const click = async (label: string) => {
      const button = [...document.querySelectorAll("button")].find((one) =>
        one.textContent?.includes(label),
      )
      await act(async () => button?.click())
      await settle()
    }
    await click("Read the data")
    await end("run-1", { status: "succeeded", outputs: { said: "1" }, endedAt: 100 })
    expect(frame.data).toEqual({ said: "1" })
    await ask(true, true)
    expect(launched).toHaveLength(1)
    expect(frame.refresh?.error).toContain("I have not approved it")
    await click("Refresh")
    expect(launched).toHaveLength(2)
  })

  it("waits while the page is hidden, then runs once", async () => {
    const { launched } = await opened()
    await see("hidden")
    await ask(false, false)
    await ask(true, false)
    await ask(false, false)
    expect(launched).toHaveLength(1)
    await see("visible")
    expect(launched.map((one) => one.reading?.force)).toEqual([false, true])
    await see("hidden")
    await see("visible")
    expect(launched).toHaveLength(2)
  })

  it("launches nothing once the page is closed", async () => {
    const { launched } = await opened()
    await see("hidden")
    await ask(false, false)
    for (const root of roots) await act(async () => root.unmount())
    roots.clear()
    await see("visible")
    expect(launched).toHaveLength(1)
  })

  it("is not offered to a form, nor to a view without a script", async () => {
    await open()
    expect([frame.refresh, frame.ask]).toEqual([undefined, undefined])
    const { script: _, ...alone } = PAGE
    await open({ view: BOARD, script: null, document: alone })
    expect([frame.refresh, frame.ask]).toEqual([undefined, undefined])
  })
})
