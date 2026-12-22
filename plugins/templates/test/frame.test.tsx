// @vitest-environment happy-dom
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { TemplatesMessages } from "../src/messages.ts"
import { BRIDGE, FRAME_HEIGHT } from "../src/shared/bridge.ts"
import { TemplateFrame } from "../src/web/components/TemplateFrame.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
catalogs.register(TemplatesMessages)

const CODE = { js: "run()", css: "", jsHash: "sha256-a", cssHash: "sha256-b" }

describe("the frame of a template, in a page of Daive", () => {
  it("has scripts and no other right, and hears its own window alone", async () => {
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <I18nProvider language="en" registry={catalogs}>
          <TemplateFrame code={CODE} title="A view" inputs={{}} data={{}} fit="content" />
        </I18nProvider>,
      ),
    )
    const frame = host.querySelector("iframe")
    assert.strictEqual(frame?.getAttribute("sandbox"), "allow-scripts")
    assert.strictEqual(frame?.getAttribute("referrerpolicy"), "no-referrer")
    assert.isNull(frame?.getAttribute("src") ?? null)
    assert.isNull(frame?.getAttribute("allow") ?? null)

    // The page itself, or a window of its own, says a height: it is not the frame's.
    await act(async () => {
      for (const source of [window, null]) {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: { daive: BRIDGE, type: "height", height: 900 },
            source: source as unknown as null,
          }),
        )
      }
    })
    assert.strictEqual(frame?.style.height, `${FRAME_HEIGHT.first}px`)
    await act(async () => root.unmount())
    host.remove()
  })
})
