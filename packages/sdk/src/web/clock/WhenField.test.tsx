// @vitest-environment happy-dom
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { coreCatalogs, type When } from "../../contracts/index.ts"
import { CatalogRegistry } from "../../i18n/index.ts"
import { I18nProvider } from "../../i18n/react.tsx"
import { componentsCatalogs } from "../../ui/index.ts"
import { sdkWebCatalogs } from "../messages.ts"
import { WhenField } from "./WhenField.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs]) {
  catalogs.register(catalog)
}

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const START: When = { _tag: "Every", minutes: 60 }

const mount = async () => {
  const seen: Array<When> = []
  const Holder = () => {
    const [when, setWhen] = useState<When>(START)
    return (
      <WhenField
        zone="Europe/Paris"
        value={when}
        onChange={(next) => {
          seen.push(next)
          setWhen(next)
        }}
      />
    )
  }
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <I18nProvider language="en" registry={catalogs}>
        <Holder />
      </I18nProvider>,
    ),
  )
  return { container, seen }
}

const type = async (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

describe("WhenField", () => {
  it("sets the moment from a sentence typed at its head, and its controls follow", async () => {
    const { container, seen } = await mount()
    const head = container.querySelector<HTMLInputElement>('input[aria-label="Say when"]')
    expect(head).not.toBeNull()
    if (head === null) return
    await type(head, "every weekday at 9")
    expect(seen.at(-1)).toEqual({
      _tag: "Days",
      days: ["mon", "tue", "wed", "thu", "fri"],
      at: ["09:00"],
    })
    // The controls under it are those of the days, and the sentence it makes is shown.
    expect(container.querySelector('[aria-label="Monday"]')?.getAttribute("aria-pressed")).toBe(
      "true",
    )
    expect(container.querySelector('[aria-label="Sunday"]')?.getAttribute("aria-pressed")).toBe(
      "false",
    )
    expect(container.textContent).toContain("Every weekday at 09:00")
  })

  it("leaves the moment as it was for a sentence it cannot read, and says so", async () => {
    const { container, seen } = await mount()
    const head = container.querySelector<HTMLInputElement>('input[aria-label="Say when"]')
    if (head === null) throw new Error("no head field")
    await type(head, "fix the pipeline")
    expect(seen).toEqual([])
    expect(head.getAttribute("aria-invalid")).toBe("true")
    expect(container.textContent).toContain("I can’t read a moment in this, so it did not change.")
    expect(container.textContent).toContain("Every hour")
  })

  it("says when 09:00 was taken for a time not said", async () => {
    const { container } = await mount()
    const head = container.querySelector<HTMLInputElement>('input[aria-label="Say when"]')
    if (head === null) throw new Error("no head field")
    await type(head, "every monday")
    expect(container.textContent).toContain("09:00, not said.")
  })
})
