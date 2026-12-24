// @vitest-environment happy-dom
import { PLUGIN_READS, type PluginRead } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { PluginReads } from "./components/PluginReads.tsx"
import { SettingsWebMessages } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
catalogs.register(SettingsWebMessages)

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
})

/** The lines the settings show for a plugin whose manifest declares `reads`. */
const linesOf = async (reads: ReadonlyArray<PluginRead>) => {
  const container = document.createElement("div")
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <I18nProvider language="en" registry={catalogs}>
        <PluginReads reads={reads} />
      </I18nProvider>,
    ),
  )
  const lines = [...container.querySelectorAll("p")].map((line) => line.textContent ?? "")
  await act(async () => root?.unmount())
  root = null
  return lines
}

describe("what a plugin reads of my sessions, in its settings", () => {
  it("is a line for each read its manifest declares, none without", async () => {
    const [edits, ...noMore] = await linesOf(["sessionEdits"])
    const [conversations] = await linesOf(["conversations"])
    assert.deepStrictEqual(noMore, [])
    assert.include(edits, "the code Claude writes")
    assert.include(conversations, "what is said in my sessions")
    assert.deepStrictEqual(await linesOf(PLUGIN_READS), [edits, conversations])
    assert.deepStrictEqual(await linesOf([]), [])
  })
})
