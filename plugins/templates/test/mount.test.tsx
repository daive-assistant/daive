// @vitest-environment happy-dom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { beforeAll, beforeEach, describe, expect, it } from "vitest"
import { BRIDGE, type Refreshing } from "../src/shared/bridge.ts"
import { mountTemplate, type TemplateProps } from "../src/web/library/mount.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** What the view got at each render, and what the frame told the page. */
const got: Array<TemplateProps> = []
const told: Array<unknown> = []
const View = (props: TemplateProps) => {
  got.push(props)
  return null
}
const last = () => got.at(-1)

/** What the page says; here the window is also the page two windows up. */
const show = (data: TemplateProps["data"], refresh: Refreshing | null) =>
  act(async () => {
    const message = { daive: BRIDGE, type: "show", inputs: {}, data, theme: "light", refresh }
    window.dispatchEvent(new MessageEvent("message", { data: message, source: window }))
  })

beforeAll(async () => {
  document.body.innerHTML = '<div id="root"></div>'
  window.postMessage = ((message: unknown) => told.push(message)) as typeof window.postMessage
  await act(async () => mountTemplate(createRoot, View))
})
beforeEach(() => {
  got.length = 0
  told.length = 0
})

describe("what a view gets to have its data read again", () => {
  it("is nothing where nothing can be read again: a form, a sample, a conversation", async () => {
    await show({ n: 0 }, null)
    expect(Object.keys(last() ?? {}).sort()).toEqual(["data", "inputs", "onError", "onSuccess"])
  })

  it("is how its data stands, and one function whatever is shown", async () => {
    await show({ n: 1 }, { refreshing: false, at: 5, error: null })
    const first = last()
    expect(first).toMatchObject({ refreshing: false, refreshedAt: 5, refreshError: null })
    await show({ n: 1 }, { refreshing: true, at: 5, error: null })
    expect(last()).toMatchObject({ data: { n: 1 }, refreshing: true })
    await show({ n: 1 }, { refreshing: false, at: 5, error: "Too long" })
    expect(last()).toMatchObject({ data: { n: 1 }, refreshing: false, refreshError: "Too long" })
    expect(last()?.refresh).toBe(first?.refresh)
  })

  it("asks the page, forced only when it says so", async () => {
    await show({ n: 2 }, { refreshing: false, at: 5, error: null })
    told.length = 0
    last()?.refresh?.()
    last()?.refresh?.({ force: true })
    expect(told).toEqual([
      { daive: BRIDGE, type: "refresh", force: false },
      { daive: BRIDGE, type: "refresh", force: true },
    ])
  })
})
