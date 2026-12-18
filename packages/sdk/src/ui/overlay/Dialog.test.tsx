// @vitest-environment happy-dom
import { act, useState } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, key, render } from "../internal/testRender.tsx"
import { Dialog } from "./Dialog.tsx"

afterEach(cleanup)

/** A page with a field, and a dialog no trigger opens (a shortcut would). */
const Page = ({
  onEscape,
  returnFocus,
}: {
  readonly onEscape?: (event: KeyboardEvent) => boolean
  readonly returnFocus?: () => void
}) => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <textarea aria-label="composer" defaultValue="half written" />
      <button type="button" aria-label="open" onClick={() => setOpen(true)} />
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Over the page"
        onEscape={onEscape}
        returnFocus={returnFocus}
      >
        <input aria-label="field" />
      </Dialog>
    </>
  )
}

const dialog = () => document.querySelector('[role="dialog"]')

const openIt = async (container: HTMLElement) => {
  await act(async () => container.querySelector<HTMLButtonElement>("button")?.click())
  expect(dialog()).not.toBeNull()
}

describe("a dialog no trigger opened", () => {
  it("lets the body use Esc first, and closes on the Esc it leaves", async () => {
    let used = true
    const { container } = await render(<Page onEscape={() => used} />)
    await openIt(container)
    await key(document.querySelector("input"), "Escape", { cancelable: true })
    expect(dialog()).not.toBeNull()
    used = false
    await key(document.querySelector("input"), "Escape", { cancelable: true })
    expect(dialog()).toBeNull()
  })

  it("puts the focus back where `returnFocus` says once it closed", async () => {
    const { container } = await render(
      <Page returnFocus={() => container.querySelector("textarea")?.focus()} />,
    )
    await openIt(container)
    await key(document.querySelector("input"), "Escape", { cancelable: true })
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    expect(dialog()).toBeNull()
    expect(document.activeElement).toBe(container.querySelector("textarea"))
  })
})
