// @vitest-environment happy-dom
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { coreCatalogs, type Workspace, type WorkspaceHint } from "../contracts/index.ts"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { sdkWebCatalogs } from "./messages.ts"
import { WorkspacesChoice } from "./WorkspacesField.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...sdkWebCatalogs]) catalogs.register(catalog)

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const workspaceOf = (name: string, remote: string | null) =>
  ({ id: name, name, path: `/work/${name}`, remote }) as unknown as Workspace

const MINE = [workspaceOf("api", "git@git.example.com:team/api.git"), workspaceOf("notes", null)]
const API: WorkspaceHint = { repo: "git.example.com/team/api", name: "api" }
const GONE: WorkspaceHint = { repo: "git.example.com/team/old", name: "old" }

const mount = async (start: ReadonlyArray<WorkspaceHint>) => {
  const seen: { value: ReadonlyArray<WorkspaceHint> } = { value: start }
  const Holder = () => {
    const [value, setValue] = useState(start)
    seen.value = value
    return <WorkspacesChoice value={value} onChange={setValue} workspaces={MINE} />
  }
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <I18nProvider language="en" registry={catalogs}>
        <Holder />
      </I18nProvider>,
    ),
  )
  const chip = (name: string) =>
    [...container.querySelectorAll("button")].find((one) => one.textContent?.includes(name))
  return {
    seen,
    pressed: (name: string) => chip(name)?.getAttribute("aria-pressed"),
    click: (name: string) => act(async () => chip(name)?.click()),
  }
}

describe("WorkspacesChoice", () => {
  it("starts on all, and restricts to each workspace picked", async () => {
    const page = await mount([])
    expect(page.pressed("All")).toBe("true")
    await page.click("api")
    expect(page.seen.value).toEqual([API])
    expect(page.pressed("All")).toBe("false")
    await page.click("notes")
    expect(page.seen.value).toEqual([API, { repo: null, name: "notes" }])
  })

  it("is on all again once the last one is taken out, or All picked", async () => {
    const page = await mount([API])
    expect(page.pressed("api")).toBe("true")
    await page.click("api")
    expect(page.seen.value).toEqual([])
    await page.click("notes")
    await page.click("All")
    expect(page.seen.value).toEqual([])
  })

  it("shows one this machine lacks, to remove", async () => {
    const page = await mount([API, GONE])
    await page.click("old")
    expect(page.seen.value).toEqual([API])
  })
})
