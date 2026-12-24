// @vitest-environment happy-dom
import { RegistryProvider, useAtomValue } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { sidePanelAtom } from "./state.ts"
import { useSidePanel } from "./useSidePanel.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const Probe = () => {
  const toggle = useSidePanel()
  return (
    <>
      <output>{useAtomValue(sidePanelAtom) ?? "folded"}</output>
      <button type="button" data-panel="dave" onClick={toggle.dave} />
      <button type="button" data-panel="devtools" onClick={toggle.devtools} />
    </>
  )
}

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ""
  localStorage.clear()
})

describe("what unfolds beside the page", () => {
  it("is one panel at a time, folded by the button that opened it, and kept", async () => {
    const container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
    await act(async () =>
      root?.render(
        <RegistryProvider>
          <Probe />
        </RegistryProvider>,
      ),
    )
    const shown = () => container.querySelector("output")?.textContent
    const press = (panel: string) =>
      act(async () => container.querySelector<HTMLButtonElement>(`[data-panel=${panel}]`)?.click())
    assert.strictEqual(shown(), "folded")
    await press("dave")
    assert.strictEqual(shown(), "dave")
    assert.strictEqual(localStorage.getItem("daive.side"), "dave")
    await press("devtools")
    assert.strictEqual(shown(), "devtools")
    await press("devtools")
    assert.strictEqual(shown(), "folded")
    assert.isNull(localStorage.getItem("daive.side"))
  })
})
