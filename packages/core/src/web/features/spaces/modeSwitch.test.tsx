// @vitest-environment happy-dom
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, HostContext } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { ModeSwitch } from "./components/ModeSwitch.tsx"
import { SpacesWebMessages } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...componentsCatalogs, SpacesWebMessages]) catalogs.register(catalog)

/** The switch only registers its shortcut with the host. */
const host = {
  registerShortcut: () => () => undefined,
  composer: { insert: () => false, focus: () => false, current: () => null },
} as unknown as AppHost

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ""
  window.location.hash = ""
})

const settle = () => act(async () => new Promise((done) => setTimeout(done, 0)))

describe("the mark of the mode", () => {
  it("goes to the other mode and back to the page I left, and turns once it moved", async () => {
    window.location.hash = "#/runs"
    const container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
    await act(async () =>
      root?.render(
        <RegistryProvider>
          <I18nProvider language="en" registry={catalogs}>
            <HostContext value={host}>
              <ModeSwitch />
            </HostContext>
          </I18nProvider>
        </RegistryProvider>,
      ),
    )
    const button = container.querySelector("button")
    const mark = container.querySelector<HTMLElement>("[data-mode]")
    assert.strictEqual(button?.getAttribute("aria-label"), "Build mode: switch to Focus")
    assert.deepStrictEqual([mark?.dataset.mode, mark?.dataset.moved], ["build", undefined])

    await act(async () => button?.click())
    await settle()
    assert.strictEqual(window.location.hash, "#/focus")
    assert.strictEqual(button?.getAttribute("aria-label"), "Focus mode: switch to Build")
    assert.deepStrictEqual([mark?.dataset.mode, mark?.dataset.moved], ["focus", ""])

    await act(async () => button?.click())
    await settle()
    assert.strictEqual(window.location.hash, "#/runs")
    assert.strictEqual(mark?.dataset.mode, "build")
  })
})
