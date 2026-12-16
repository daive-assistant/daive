// @vitest-environment happy-dom
import { act } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "../internal/testRender.tsx"
import { AsyncContent, Loadable } from "./AsyncContent.tsx"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(async () => {
  await cleanup()
  vi.useRealTimers()
})

const view = (state: Loadable<ReadonlyArray<string>>, onRetry?: () => void) => (
  <AsyncContent
    state={state}
    skeleton={<p>skeleton</p>}
    isEmpty={(items) => items.length === 0}
    empty={<p>empty</p>}
    errorTitle="The sessions could not be read"
    onRetry={onRetry}
  >
    {(items) => (
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    )}
  </AsyncContent>
)

describe("AsyncContent", () => {
  it("shows the skeleton only after 150 ms", async () => {
    const { container } = await render(view(Loadable.loading))
    expect(container.textContent).not.toContain("skeleton")
    await act(async () => {
      vi.advanceTimersByTime(160)
    })
    expect(container.textContent).toContain("skeleton")
  })

  it("shows the value, or the empty state", async () => {
    const { container, rerender } = await render(view(Loadable.ready(["a", "b"])))
    expect(container.querySelectorAll("li")).toHaveLength(2)
    await rerender(view(Loadable.ready([])))
    expect(container.textContent).toContain("empty")
  })

  it("shows an error with a retry", async () => {
    const onRetry = vi.fn()
    const { container } = await render(
      view(Loadable.failed("The server does not answer."), onRetry),
    )
    expect(container.querySelector("[role=alert]")?.textContent).toContain(
      "The sessions could not be read",
    )
    const retry = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Retry"),
    )
    await act(async () => retry?.click())
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it("keeps the last good reading under a banner when a refresh fails", async () => {
    const at = Date.now() - 5 * 60_000
    const { container } = await render(view(Loadable.failed("down", { value: ["kept"], at })))
    expect(container.querySelector("li")?.textContent).toBe("kept")
    expect(container.textContent).toContain("showing the reading of")
  })
})
