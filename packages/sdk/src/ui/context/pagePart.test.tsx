// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest"
import { Form } from "../forms/Form.tsx"
import { cleanup, render } from "../internal/testRender.tsx"
import { Dialog } from "../overlay/Dialog.tsx"
import { type DescribedPart, PageContextPort, type PartRegistry } from "./pagePart.ts"

afterEach(cleanup)

/** A registry as the app's, reduced to what the port needs: its entries, read on demand. */
const registryForTest = () => {
  const entries = new Map<number, () => DescribedPart | null>()
  let next = 0
  let changes = 0
  const registry: PartRegistry = {
    add: (read) => {
      const id = next++
      entries.set(id, read)
      return {
        changed: () => {
          changes += 1
        },
        remove: () => {
          entries.delete(id)
        },
      }
    },
  }
  const read = () => [...entries.values()].map((one) => one()).filter((part) => part !== null)
  return { registry, read, changes: () => changes }
}

describe("the design system's describers", () => {
  it("say which dialog is open, its title read from the page, and nothing once closed", async () => {
    const { registry, read } = registryForTest()
    const dialog = (open: boolean) => (
      <PageContextPort value={registry}>
        <Dialog open={open} onOpenChange={() => {}} title={<span>Renommer la session</span>} dirty>
          <p>body</p>
        </Dialog>
      </PageContextPort>
    )
    const shown = await render(dialog(true))
    expect(read()).toEqual([
      {
        owner: "core",
        kind: "dialog",
        fields: {
          title: { value: "Renommer la session", sensitivity: "written" },
          dirty: { value: true, sensitivity: "technical" },
        },
      },
    ])
    await shown.rerender(dialog(false))
    expect(read()).toEqual([])
  })

  it("say a form is there, its name and how many fields, and forget it once unmounted", async () => {
    const { registry, read, changes } = registryForTest()
    const shown = await render(
      <PageContextPort value={registry}>
        <Form onSubmit={() => {}} aria-label="Settings">
          <input aria-label="Nom" defaultValue="secret value" />
          <textarea aria-label="Notes" />
        </Form>
      </PageContextPort>,
    )
    expect(read()).toEqual([
      {
        owner: "core",
        kind: "form",
        fields: {
          label: { value: "Settings", sensitivity: "written" },
          fields: { value: 2, sensitivity: "technical" },
        },
      },
    ])
    expect(JSON.stringify(read())).not.toContain("secret value")
    expect(changes()).toBeGreaterThan(0)
    await shown.unmount()
    expect(read()).toEqual([])
  })

  it("describe nothing without a port", async () => {
    const shown = await render(
      <Dialog open onOpenChange={() => {}} title="Sans port">
        <p>body</p>
      </Dialog>,
    )
    expect(shown.container).toBeDefined()
  })
})
