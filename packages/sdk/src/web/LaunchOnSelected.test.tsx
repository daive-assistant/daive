// @vitest-environment happy-dom
import { act, type ReactNode, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { type TargetRef, targetKey } from "../contracts/index.ts"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { componentsCatalogs, List } from "../ui/index.ts"
import { type AppHost, HostContext, type LaunchInput } from "./host.tsx"
import { sdkWebCatalogs } from "./messages.ts"
import { LaunchOnSelected } from "./TargetListFrame.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...componentsCatalogs, ...sdkWebCatalogs]) catalogs.register(catalog)

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

/** Mounts `ui` under a host whose launch dialog records what it is opened on. */
const render = async (ui: ReactNode) => {
  const launched: Array<LaunchInput> = []
  const host = {
    launch: (input: LaunchInput) => launched.push(input),
    composer: { insert: () => false, focus: () => false, current: () => null },
  } as unknown as AppHost
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <HostContext.Provider value={host}>
        <I18nProvider language="en" registry={catalogs}>
          {ui}
        </I18nProvider>
      </HostContext.Provider>,
    ),
  )
  return { container, launched }
}

const ROWS: ReadonlyArray<TargetRef> = ["1", "2", "3"].map((id) => ({
  kind: "forge.merge_request",
  id,
}))

/** A list of targets as a plugin's page draws it: a checkbox per row, `Launch on N` above. */
const Selectable = () => {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  return (
    <>
      <LaunchOnSelected targets={ROWS.filter((ref) => selected.has(targetKey(ref)))} />
      <List
        aria-label="Targets"
        items={ROWS}
        getKey={targetKey}
        selection={{ selected, onChange: setSelected }}
        selectLabel={(ref) => `Select ${ref.id}`}
        renderRow={(ref) => <span>{ref.id}</span>}
      />
    </>
  )
}

const button = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll("button")].find((one) => one.textContent === label)

const check = (container: HTMLElement, label: string) =>
  act(async () => {
    const box = container.querySelector<HTMLElement>(`[aria-label="${label}"]`)
    box?.click()
  })

describe("LaunchOnSelected", () => {
  it("offers nothing while no row is selected", async () => {
    const { container } = await render(<Selectable />)
    expect(
      [...container.querySelectorAll("button")].some((one) =>
        one.textContent?.startsWith("Launch on"),
      ),
    ).toBe(false)
  })

  it("launches on the two rows checked, as a batch", async () => {
    const { container, launched } = await render(<Selectable />)
    await check(container, "Select 1")
    await check(container, "Select 3")
    const launch = button(container, "Launch on 2")
    expect(launch).toBeDefined()
    await act(async () => launch?.click())
    expect(launched).toEqual([{ targets: [ROWS[0], ROWS[2]], batch: true }])
  })

  it("launches on one row alone, not as a batch", async () => {
    const { container, launched } = await render(<Selectable />)
    await check(container, "Select 2")
    await act(async () => button(container, "Launch on 1")?.click())
    expect(launched).toEqual([{ targets: [ROWS[1]] }])
  })
})
