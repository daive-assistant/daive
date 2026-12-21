// @vitest-environment happy-dom
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import {
  completeFilter,
  EMPTY_FILTER,
  type FilterGrammar,
  type FilterGroup,
  printFilter,
} from "../contracts/index.ts"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { componentsCatalogs } from "../ui/index.ts"
import { ConditionsField } from "./FilterDialog.tsx"
import { sdkWebCatalogs } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...componentsCatalogs, ...sdkWebCatalogs]) catalogs.register(catalog)

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

/** The fields of a step's outputs and its target, as a plugin's `If` would name them. */
const grammar: FilterGrammar = {
  fields: [
    { name: "review.findings.count", type: "number" },
    { name: "target.pipeline", type: "choice", choices: ["running", "success", "failed"] },
  ],
}

const WORDS: Readonly<Record<string, string>> = {
  "review.findings.count": "Findings of Review",
  "target.pipeline": "Pipeline",
}

/** The editor held in state, as a plugin's form holds it; each change is kept. */
const mount = async () => {
  const seen: Array<FilterGroup> = []
  const Form = () => {
    const [value, setValue] = useState<FilterGroup>(EMPTY_FILTER)
    return (
      <ConditionsField
        grammar={grammar}
        words={{ field: (field) => WORDS[field] ?? field }}
        value={value}
        onChange={(next) => {
          seen.push(next)
          setValue(next)
        }}
        firstField="review.findings.count"
        empty="No condition yet."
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
        <Form />
      </I18nProvider>,
    ),
  )
  return { container, seen }
}

/** Types `text` in a React-controlled input. */
const typeIn = async (input: HTMLInputElement, text: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  await act(async () => {
    setter?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

describe("ConditionsField", () => {
  it("edits conditions on fields whose names hold dots and digits", async () => {
    const { container, seen } = await mount()
    expect(container.textContent).toContain("No condition yet.")
    const add = [...container.querySelectorAll("button")].find(
      (one) => one.textContent === "Condition",
    )
    await act(async () => add?.click())
    expect(container.querySelectorAll('[data-testid="filter-condition"]')).toHaveLength(1)
    expect(container.textContent).toContain("Findings of Review")

    const value = container.querySelector<HTMLInputElement>('input[aria-label="Value"]')
    expect(value).not.toBeNull()
    if (value) await typeIn(value, "2")
    const last = seen.at(-1)
    expect(last === undefined ? null : printFilter(grammar, completeFilter(grammar, last))).toBe(
      "review.findings.count:2",
    )
  })
})
