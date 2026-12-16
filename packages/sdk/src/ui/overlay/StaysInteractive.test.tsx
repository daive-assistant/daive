// @vitest-environment happy-dom
import { act, useState } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, click, render } from "../internal/testRender.tsx"
import { Dialog } from "./Dialog.tsx"
import { StaysInteractive } from "./StaysInteractive.tsx"

afterEach(cleanup)

const Page = ({ withTool = true }: { readonly withTool?: boolean }) => {
  const [open, setOpen] = useState(true)
  return (
    <>
      <main>
        <p>the page</p>
      </main>
      {withTool ? (
        <StaysInteractive as="aside" aria-label="tool">
          <button type="button">pause</button>
        </StaysInteractive>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen} title="A dialog">
        <p>body</p>
      </Dialog>
    </>
  )
}

const hidden = (element: Element | null): boolean => {
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    if (node.getAttribute("aria-hidden") === "true") return true
  }
  return false
}

describe("a layer that stays interactive under a modal dialog", () => {
  it("stays visible to assistive technologies while the page around it is hidden", async () => {
    const { container } = await render(<Page />)
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(hidden(container.querySelector("button"))).toBe(false)
    expect(hidden(container.querySelector("main"))).toBe(true)
  })

  it("is still kept visible when it mounts after the dialog opened", async () => {
    const { container, rerender } = await render(<Page withTool={false} />)
    expect(container.querySelector("aside")).toBeNull()
    await rerender(<Page />)
    expect(hidden(container.querySelector("aside button"))).toBe(false)
    expect(hidden(container.querySelector("main"))).toBe(true)
  })

  it("never counts as outside the dialog: pressing or focusing in it leaves the dialog open", async () => {
    const { container } = await render(<Page />)
    const button = container.querySelector("button")
    await click(button)
    await act(async () => button?.focus())
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it("keeps the focus it was given, which the dialog's trap would take back", async () => {
    const { container } = await render(<Page />)
    const button = container.querySelector("button")
    await act(async () => button?.focus())
    expect(document.activeElement).toBe(button)
  })

  it("is not what makes the page's own outside click safe: the page still closes the dialog", async () => {
    const { container } = await render(<Page />)
    await click(container.querySelector("main p"))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
})
