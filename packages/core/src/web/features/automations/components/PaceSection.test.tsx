// @vitest-environment happy-dom
import { coreCatalogs, type RuleSpec } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { sdkWebCatalogs } from "@daive/sdk/web"
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { AutomationsWebMessages } from "../messages.ts"
import { type Editing, newEditing, specOf } from "../model/editor.ts"
import { PaceSection } from "./PaceSection.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  AutomationsWebMessages,
]) {
  catalogs.register(catalog)
}

let root: Root | null = null

afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ""
})

/** The section on a new automation, and what would be saved of it now. */
const mount = async () => {
  let spec: RuleSpec | null = null
  const Form = () => {
    const [editing, setEditing] = useState<Editing>({
      ...newEditing(),
      events: [{ name: "core.run.failed", where: {} }],
    })
    spec = specOf("a", editing, { kind: "agent", name: "a" })
    return <PaceSection editing={editing} setEditing={setEditing} issues={[]} />
  }
  const container = document.body.appendChild(document.createElement("div"))
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <I18nProvider language="en" registry={catalogs}>
        <Form />
      </I18nProvider>,
    ),
  )
  return { container, saved: () => spec }
}

describe("how often an automation starts, in its editor", () => {
  it("gathers its events once I switch it on, and stops when I switch it off", async () => {
    const { container, saved } = await mount()
    const gather = container.querySelector<HTMLElement>('[role="switch"]')
    expect(container.textContent).not.toContain("Wait until it is quiet for")
    expect(saved()).not.toHaveProperty("gather")
    await act(async () => gather?.click())
    expect(container.textContent).toContain("Wait until it is quiet for")
    expect(saved()?.gather).toEqual({ quietMs: 60_000, atMostMs: 300_000 })
    await act(async () => gather?.click())
    expect(saved()).not.toHaveProperty("gather")
  })

  it("takes a cap of a day of its own", async () => {
    const { container, saved } = await mount()
    const input = container.querySelector("input[inputmode=numeric]") as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "40")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(saved()?.perDay).toBe(40)
  })
})
