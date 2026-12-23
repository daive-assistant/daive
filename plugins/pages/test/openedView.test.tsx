// @vitest-environment happy-dom
import type { MyScript } from "@daive/plugin-scripts/shared"
import type { CompiledCode, FormAnswer, TemplateFile } from "@daive/plugin-templates/shared"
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
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PagesMessages } from "../src/messages.ts"
import type { PageDocument } from "../src/shared/page.ts"
import { OpenedView } from "../src/web/components/OpenedView.tsx"

/** How the view answers, in place of a frame, and the data it was last shown. */
const frame = vi.hoisted(() => ({
  answer: null as ((answer: FormAnswer, mine: boolean) => void) | null,
  data: null as unknown,
}))
vi.mock("@daive/plugin-templates/web", () => ({
  TemplateFrame: (props: { onAnswer: typeof frame.answer; data: unknown }) => {
    frame.answer = props.onAnswer
    frame.data = props.data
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
  outcome: LaunchOutcome = { _tag: "Launched", run: "run-1" },
) => {
  const launched: Array<LaunchNowInput> = []
  const host = {
    launchNow: async (input: LaunchNowInput) => {
      launched.push(input)
      await new Promise((done) => setTimeout(done, 0))
      return outcome
    },
    RunWaits: () => null,
    composer: { insert: () => false, focus: () => false, current: () => null },
  } as unknown as AppHost
  const core = (tag: string) =>
    tag === "WatchRun"
      ? Stream.concat(Stream.make({ id: "run-1", waits: [], ...run }), Stream.never)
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
