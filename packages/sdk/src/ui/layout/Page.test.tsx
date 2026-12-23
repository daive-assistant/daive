// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "../internal/testRender.tsx"
import { Tabs } from "../primitives/Tabs.tsx"
import { Page, PageHeader, PageMarkContext } from "./Page.tsx"

afterEach(async () => {
  vi.unstubAllGlobals()
  await cleanup()
})

const page = (
  <Page header={<PageHeader title="Templates" documentTitle="Templates" sticky={false} />}>
    <p>body</p>
  </Page>
)

describe("PageHeader", () => {
  it("shows no mark when the frame gives none", async () => {
    const { container } = await render(page)
    expect(container.querySelector("[data-mark]")).toBeNull()
  })

  it("shows the mark the frame gives, on the title's line", async () => {
    const { container } = await render(
      <PageMarkContext value={<span data-mark>Experimental</span>}>{page}</PageMarkContext>,
    )
    const mark = container.querySelector("[data-mark]")
    expect(mark?.textContent).toBe("Experimental")
    expect(mark?.parentElement?.querySelector("h1")?.textContent).toBe("Templates")
  })

  it("lets its actions go under the title, which keeps its room, when both do not fit", async () => {
    const actions = <button type="button">Settings</button>
    const { container } = await render(
      <Page header={<PageHeader title="#incidents" documentTitle="#incidents" actions={actions} />}>
        <p>body</p>
      </Page>,
    )
    const beside = container.querySelector("button")?.parentElement
    const row = beside?.parentElement
    const classes = (one: Element | null | undefined) => one?.className.split(" ")
    expect(classes(row)).toContain("flex-wrap")
    expect(classes(beside)).toEqual(expect.arrayContaining(["max-w-full", "flex-wrap"]))
    expect(row?.firstElementChild?.querySelector("h1")?.textContent).toBe("#incidents")
    expect(classes(row?.firstElementChild)).toEqual(
      expect.arrayContaining(["min-w-0", "flex-1", "basis-48"]),
    )
  })
})

/** The page scrolled under its header: the sentinel above it is out of sight, the header sticks. */
class Scrolled {
  readonly callback: (entries: ReadonlyArray<{ readonly isIntersecting: boolean }>) => void
  constructor(callback: Scrolled["callback"]) {
    this.callback = callback
  }
  observe() {
    this.callback([{ isIntersecting: false }])
  }
  disconnect() {}
}

/** The bottom padding of the header's content, without the classes of a variant. */
const paddingBottom = (container: HTMLElement) =>
  (container.querySelector("header > div")?.className ?? "")
    .split(" ")
    .filter((name) => name.startsWith("pb-"))

const controls = <input aria-label="Search" />
const tabs = (
  <Tabs
    aria-label="Tabs"
    value="one"
    items={[
      { value: "one", label: "One", href: "/one" },
      { value: "two", label: "Two", href: "/two" },
    ]}
  />
)

describe("PageHeader's toolbar (I-4)", () => {
  it("leaves room under a toolbar of controls once the header sticks", async () => {
    vi.stubGlobal("IntersectionObserver", Scrolled)
    const { container } = await render(
      <Page header={<PageHeader title="Sessions" documentTitle="Sessions" toolbar={controls} />}>
        <p>body</p>
      </Page>,
    )
    expect(container.querySelector("header")?.hasAttribute("data-stuck")).toBe(true)
    expect(paddingBottom(container)).toEqual(["pb-3"])
  })

  it("leaves room under a toolbar of controls on a page that fills its panel", async () => {
    const { container } = await render(
      <Page
        width="fill"
        header={<PageHeader title="Script" documentTitle="Script" toolbar={controls} />}
      >
        <p>body</p>
      </Page>,
    )
    expect(paddingBottom(container)).toEqual(["pb-4"])
  })

  it("leaves the body's room under a toolbar of controls before the header sticks", async () => {
    const { container } = await render(
      <Page header={<PageHeader title="Sessions" documentTitle="Sessions" toolbar={controls} />}>
        <p>body</p>
      </Page>,
    )
    expect(paddingBottom(container)).toEqual(["pb-0"])
  })

  it("sets a toolbar of tabs on the header's edge, its line on the header's", async () => {
    vi.stubGlobal("IntersectionObserver", Scrolled)
    const { container } = await render(
      <Page header={<PageHeader title="Debug" documentTitle="Debug" toolbar={tabs} />}>
        <p>body</p>
      </Page>,
    )
    const content = container.querySelector("header > div")
    expect(content?.querySelector("[data-tab-strip]")).not.toBeNull()
    expect(content?.className.split(" ")).toContain("has-[[data-tab-strip]]:pb-0")
  })
})
