// @vitest-environment happy-dom
import { type Launchable, literal } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, HostContext } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { ActionTicks } from "./components/ActionTicks.tsx"
import { SpacesWebMessages } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...componentsCatalogs, SpacesWebMessages]) catalogs.register(catalog)

const host = { plugins: [] } as unknown as AppHost

const action = (name: string): Launchable =>
  ({
    subject: { kind: "script", name },
    label: literal(name),
    digest: `${name}-now`,
  }) as unknown as Launchable

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ""
})

describe("what Buddy may start alone", () => {
  it("ticks what I ticked as it still is, never what changed nor what Claude suggests", async () => {
    const container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
    const set: Array<readonly [string, boolean]> = []
    await act(async () =>
      root?.render(
        <RegistryProvider>
          <I18nProvider language="en" registry={catalogs}>
            <HostContext value={host}>
              <ActionTicks
                launchables={[action("plain"), action("mine"), action("moved"), action("idea")]}
                freed={
                  new Map([
                    ["script:mine", "mine-now"],
                    ["script:moved", "moved-before"],
                  ])
                }
                suggested={["script:idea", "script:unknown"]}
                onSet={(one, on) => set.push([one.subject.name, on])}
              />
            </HostContext>
          </I18nProvider>
        </RegistryProvider>,
      ),
    )
    const rows = [...container.querySelectorAll("li")]
    const boxOf = (row: Element | undefined) =>
      row?.querySelector<HTMLElement>("input[type=checkbox], [role=checkbox]")
    const ticked = (row: Element) => {
      const box = boxOf(row)
      return box instanceof HTMLInputElement
        ? box.checked
        : box?.getAttribute("aria-checked") === "true"
    }
    const rowOf = (name: string) => rows.find((row) => row.textContent?.startsWith(name))
    assert.deepStrictEqual(
      rows.map((row) => [row.textContent, ticked(row)]),
      [
        ["mine", true],
        ["movedIt changed since I ticked it: Buddy asks again.Let it as it is now", false],
        ["ideaSuggested", false],
        ["plain", false],
      ],
    )
    await act(async () => boxOf(rowOf("idea"))?.click())
    assert.deepStrictEqual(set, [["idea", true]])
  })
})
