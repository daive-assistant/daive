// @vitest-environment happy-dom
import { type Choices, coreCatalogs, type Launchable, literal, plan } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import {
  type ActionPreviewProps,
  NO_SLOTS,
  type PluginSlots,
  SlotsContext,
  sdkWebCatalogs,
} from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { LaunchForm } from "./components/LaunchForm.tsx"
import { fieldsOf } from "./components/launchFields.ts"
import { CatalogWebMessages } from "./messages.ts"
import { chooseInto, valuesOf } from "./model/launchModel.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs]) {
  catalogs.register(catalog)
}
catalogs.register(CatalogWebMessages)

const probe: Launchable = {
  subject: { kind: "probe", name: "new" },
  digest: "d",
  label: literal("Probe"),
  description: literal(""),
  inputs: [
    { name: "goal", type: "text", label: literal("Goal") },
    { name: "until", type: "string", label: literal("Until"), required: false },
    { name: "rounds", type: "number", label: literal("Rounds"), more: true, default: 20 },
    { name: "isolated", type: "boolean", label: literal("Its own copy"), more: true },
  ],
  outputs: [],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
}

/** The kind's "What will run": one number of the output, a button that points at it. */
const ProbePreview = ({ choose }: ActionPreviewProps) => (
  <button type="button" onClick={() => choose({ until: "# failed = 0" })}>
    14
  </button>
)

const slots: PluginSlots = {
  ...NO_SLOTS,
  actionLooks: new Map([
    ["probe", { plugin: "probe", value: { icon: () => null, Preview: ProbePreview } }],
  ]),
}

/** The form as the dialog and the card hold it: the draft in state, the plan computed from it. */
const Form = () => {
  const [choices, setChoices] = useState<Choices>({ inputs: {}, workspace: null })
  const planned = plan({
    launchable: probe,
    targets: [],
    kinds: [],
    workspaces: [],
    reads: {},
    choices,
  })
  return (
    <LaunchForm
      launchable={probe}
      planned={planned}
      fields={fieldsOf(probe, planned, [], {})}
      values={valuesOf(planned)}
      onInput={(name, value) =>
        setChoices((now) => ({ ...now, inputs: { ...now.inputs, [name]: value } }))
      }
      onChoose={(chosen) => setChoices((now) => chooseInto(now, chosen))}
      preview
      needs={[]}
    />
  )
}

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const render = async () => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider>
        <I18nProvider language="en" registry={catalogs}>
          <SlotsContext value={slots}>
            <Form />
          </SlotsContext>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  return container
}

const inputLabelled = (container: HTMLElement, label: string): HTMLInputElement | null => {
  const found = [...container.querySelectorAll("label")].find(
    (one) => one.textContent?.trim().startsWith(label) === true,
  )
  const id = found?.getAttribute("for")
  return id === null || id === undefined
    ? null
    : (container.querySelector(`[id="${id}"]`) as HTMLInputElement | null)
}

describe("the launch form", () => {
  it("folds the inputs marked more under More, which says their values", async () => {
    const container = await render()
    const more = [...container.querySelectorAll("button")].find((one) =>
      one.textContent?.startsWith("More"),
    )
    expect(more?.getAttribute("aria-expanded")).toBe("false")
    expect(container.querySelector("[data-testid=launch-more-summary]")?.textContent).toBe(
      "20 · Its own copy: off",
    )
    // Folded, its fields are inert: out of the keyboard's way until I open it.
    expect(container.querySelector("[data-testid=launch-more]")?.closest("[inert]")).not.toBeNull()
    await act(async () => more?.click())
    expect(more?.getAttribute("aria-expanded")).toBe("true")
  })

  it("fills a field from what the kind's preview chooses", async () => {
    const container = await render()
    const until = inputLabelled(container, "Until")
    expect(until?.value).toBe("")
    const fourteen = [...container.querySelectorAll("button")].find(
      (one) => one.textContent === "14",
    )
    await act(async () => fourteen?.click())
    expect(inputLabelled(container, "Until")?.value).toBe("# failed = 0")
  })
})
