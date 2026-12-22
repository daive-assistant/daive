// @vitest-environment happy-dom
import { act, useState } from "react"
import { afterEach, expect, it } from "vitest"
import { cleanup, render } from "../internal/testRender.tsx"
import { SchemaFields } from "./SchemaFields.tsx"
import type { FieldDescriptor } from "./schema.ts"

afterEach(cleanup)

const PEOPLE: FieldDescriptor = {
  kind: "array",
  name: "people",
  label: "People",
  required: true,
  item: {
    kind: "object",
    name: "",
    label: "",
    required: true,
    fields: [{ kind: "text", name: "name", label: "Name", required: true }],
  },
}

it("keeps the keyboard in a list: on the item I add, then on the button that adds", async () => {
  let held: Readonly<Record<string, unknown>> = {}
  const Page = () => {
    const [values, setValues] = useState<Readonly<Record<string, unknown>>>({ people: [] })
    held = values
    return (
      <SchemaFields
        fields={[PEOPLE]}
        values={values}
        onChange={(name, value) => setValues((before) => ({ ...before, [name]: value }))}
      />
    )
  }
  const { container: host } = await render(<Page />)
  const button = (words: RegExp) => {
    const found = [...host.querySelectorAll("button")].find((one) =>
      words.test(one.getAttribute("aria-label") ?? one.textContent ?? ""),
    )
    if (found === undefined) throw new Error(`no button ${words}`)
    return found
  }

  await act(async () => button(/^Add an item/).click())
  await act(async () => button(/^Add an item/).click())
  const inputs = [...host.querySelectorAll("input")]
  expect(inputs).toHaveLength(2)
  expect(document.activeElement).toBe(inputs[1])

  await act(async () => button(/^Remove/).click())
  expect(held.people).toHaveLength(1)
  expect(document.activeElement).toBe(button(/^Add an item/))
})
