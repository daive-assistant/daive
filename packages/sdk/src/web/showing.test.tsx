// @vitest-environment happy-dom
import { RegistryProvider, useAtomValue } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { glancingAtom, showingAtom, useShowing } from "./showing.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<Root> = []
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount())
  document.body.innerHTML = ""
})

/** What both atoms hold, written where the test reads them. */
const Places = () => (
  <>
    <output data-testid="showing">{useAtomValue(showingAtom).join(",")}</output>
    <output data-testid="glancing">{useAtomValue(glancingAtom).join(",")}</output>
  </>
)

const Shows = ({ paths, glance }: { paths: ReadonlyArray<string>; glance?: boolean }) => {
  useShowing(paths, glance === undefined ? undefined : { glance })
  return null
}

const mount = async (ui: ReactNode) => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  const render = (next: ReactNode) =>
    act(async () =>
      root.render(
        <RegistryProvider>
          {next}
          <Places />
        </RegistryProvider>,
      ),
    )
  await render(ui)
  const read = (id: string) => container.querySelector(`[data-testid="${id}"]`)?.textContent
  return { render, read }
}

describe("useShowing", () => {
  it("shows its paths as the route is, without `glance`", async () => {
    const mounted = await mount(<Shows paths={["/sessions/a"]} />)
    assert.strictEqual(mounted.read("showing"), "/sessions/a")
    assert.strictEqual(mounted.read("glancing"), "")
  })

  it("glances at its paths with `glance`: never shown, so nothing is read", async () => {
    const mounted = await mount(<Shows paths={["/sessions/a", "/sessions/b"]} glance />)
    assert.strictEqual(mounted.read("showing"), "")
    assert.strictEqual(mounted.read("glancing"), "/sessions/a,/sessions/b")
  })

  it("keeps a place while one component still shows it, and lets it go after", async () => {
    const mounted = await mount(
      <>
        <Shows paths={["/sessions/a"]} glance />
        <Shows paths={["/sessions/a"]} glance />
      </>,
    )
    assert.strictEqual(mounted.read("glancing"), "/sessions/a,/sessions/a")
    await mounted.render(<Shows paths={["/sessions/a"]} glance />)
    assert.strictEqual(mounted.read("glancing"), "/sessions/a")
    await mounted.render(null)
    assert.strictEqual(mounted.read("glancing"), "")
  })
})
