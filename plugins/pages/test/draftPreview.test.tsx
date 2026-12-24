// @vitest-environment happy-dom
import { coreCatalogs } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { PagesMessages } from "../src/messages.ts"
import type { DraftView } from "../src/shared/rpcs.ts"
import { DraftPreview } from "../src/web/components/DraftPreview.tsx"
import { draftViewAtom } from "../src/web/data/atoms.ts"

const frame = vi.hoisted(() => ({ props: null as object | null }))
vi.mock("@daive/plugin-templates/web", () => ({
  TemplateFrame: (props: object) => {
    frame.props = props
    return null
  },
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const one of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, PagesMessages]) {
  catalogs.register(one)
}

const VIEW = {
  own: true,
  name: null,
  digest: "d",
  file: { version: 1, label: "Board", description: "", inputs: [] },
  files: [{ path: "fixtures/one.json", content: '{ "inputs": {}, "data": { "said": "42" } }' }],
  issues: [],
} as unknown as DraftView

it("a preview on a sample gives the view nothing to read its data again with", async () => {
  const compiled = { _tag: "Compiled", code: { js: "", css: "", jsHash: "", cssHash: "" } }
  const root = createRoot(document.body.appendChild(document.createElement("div")))
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={[[draftViewAtom("d one") as never, AsyncResult.success(compiled) as never]]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <DraftPreview id="one" title="Board" view={VIEW} />
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  expect(frame.props).toMatchObject({ data: { said: "42" } })
  expect(frame.props).not.toHaveProperty("refresh")
  expect(frame.props).not.toHaveProperty("onRefresh")
  await act(async () => root.unmount())
})
