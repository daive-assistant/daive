// @vitest-environment happy-dom
import { coreCatalogs } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, DaiveClient, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { AgentMessages } from "../src/messages.ts"
import type { AgentDocument } from "../src/shared/document.ts"
import { AgentClient } from "../src/web/data/atoms.ts"
import { AgentEditPage } from "../src/web/pages/AgentEditorPage.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, AgentMessages]) {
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

const REVIEW: AgentDocument = {
  version: 1,
  name: "review",
  label: "Review",
  description: "",
  inputs: [],
  bindings: [],
  instructions: "Read it.",
  autonomy: "acceptEdits",
} as unknown as AgentDocument

/** The editor of the agent Review, saved as it is; what was sent to be saved. */
const open = async () => {
  const saved: Array<unknown> = []
  const entry = {
    name: "review",
    document: REVIEW,
    issues: [],
    digest: "d1",
    file: "review.json",
    updatedAt: 1,
  }
  const plugin = (tag: string, payload: unknown) => {
    if (tag === "WatchAgents") return live([entry])
    if (tag === "SaveAgent") saved.push(payload)
    return tag.startsWith("Watch") ? Stream.never : Effect.never
  }
  const core = (tag: string) => (tag.startsWith("Watch") ? Stream.never : Effect.never)
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={[
          [DaiveClient.runtime.layer as never, Layer.succeed(DaiveClient, core as never)],
          [AgentClient.runtime.layer as never, Layer.succeed(AgentClient, plugin as never)],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={host}>
            <AgentEditPage params={{ name: "review" }} />
          </HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return { saved }
}

const schemaField = () => shown().querySelector<HTMLTextAreaElement>("textarea")

describe("the editor of an agent, step by step", () => {
  it("keeps the name of an input I typed and did not add", async () => {
    await open()
    await goTo("Launch")
    const field = () => shown().querySelector<HTMLInputElement>('input[aria-label="New input"]')
    await type(field(), "branch")
    await goTo("Instructions")
    expect(shown().dataset.wizardStep).toBe("instructions")
    await goTo("Launch")
    expect(field()?.value).toBe("branch")
  })

  it("keeps a JSON Schema that does not read, and leads a save to it", async () => {
    const { saved } = await open()
    await goTo("Launch")
    await press("JSON Schema", shown())
    await type(schemaField(), "{ not a schema")
    // Nothing else changed: the bar still offers to save, and the save says why it can't.
    await goTo("Identity")
    const launch = () =>
      all('nav[aria-label="Steps"] button').find((one) => one.textContent?.includes("Launch"))
    expect(launch()?.textContent).toContain("1 problem")
    await press("Save")
    expect(saved).toEqual([])
    expect(shown().dataset.wizardStep).toBe("launch")
    expect(document.activeElement).toBe(schemaField())
    expect(schemaField()?.value).toBe("{ not a schema")
    expect(shown().textContent).toContain("A JSON Schema I am writing is not in the draft yet")
  })

  it("leads to the outputs when theirs is the schema that does not read", async () => {
    const { saved } = await open()
    await goTo("Result")
    await press("Fields", shown())
    await press("JSON Schema", shown())
    await type(schemaField(), "[")
    await goTo("Identity")
    await press("Save")
    expect(saved).toEqual([])
    expect(shown().dataset.wizardStep).toBe("result")
    expect(document.activeElement).toBe(schemaField())
  })
})
