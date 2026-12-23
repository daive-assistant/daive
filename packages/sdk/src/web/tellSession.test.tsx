// @vitest-environment happy-dom
import { afterEach, assert, beforeEach, describe, it, vi } from "@effect/vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { type AppHost, HostContext, type HostToast } from "./host.tsx"
import { sdkWebCatalogs } from "./messages.ts"
import { PluginScopeContext, pluginScopeOf } from "./plugin.ts"
import { useTellSession } from "./tellSession.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of sdkWebCatalogs) catalogs.register(catalog)

const inserted: Array<ReadonlyArray<unknown>> = []
const toasts: Array<HostToast> = []
/** Whether the composer of the session can be reached. */
let reached = true
let told = 0

const host = {
  toast: (toast: HostToast) => toasts.push(toast),
  composer: {
    insert: (...asked: ReadonlyArray<unknown>) => {
      if (reached) inserted.push(asked)
      return reached
    },
  },
} as unknown as AppHost

const Teller = () => {
  const tell = useTellSession({
    service: "Acme",
    thing: "issue",
    told: { literal: "told" },
    notTold: { literal: "not told" },
  })
  const change = {
    session: "s1",
    key: "ENG-31",
    at: 0,
    changes: ["state changed", "title changed"],
  }
  return (
    <button type="button" onClick={() => tell(change, () => told++)}>
      Tell
    </button>
  )
}

let root: Root | null = null
beforeEach(() => {
  vi.useFakeTimers()
  inserted.length = 0
  toasts.length = 0
  reached = true
  told = 0
  window.location.hash = ""
})
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ""
  vi.useRealTimers()
})

const press = async () => {
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <I18nProvider language="en" registry={catalogs}>
        <HostContext.Provider value={host}>
          <PluginScopeContext.Provider value={pluginScopeOf("acme")}>
            <Teller />
          </PluginScopeContext.Provider>
        </HostContext.Provider>
      </I18nProvider>,
    ),
  )
  await act(async () => container.querySelector("button")?.click())
}
const later = (ms: number) => act(async () => vi.advanceTimersByTime(ms))

describe("Tell the session", () => {
  it("puts what changed in its composer, signed by the plugin", async () => {
    await press()
    const [[plugin, session, sentence, options] = []] = inserted
    assert.deepStrictEqual([plugin, session, options], ["acme", "s1", { focus: true }])
    assert.match(
      String(sentence),
      /^ENG-31 changed in Acme at .+: state changed, title changed\. Read the issue again before going on\.$/,
    )
    assert.strictEqual(told, 1)
    assert.deepStrictEqual(toasts, [{ title: { literal: "told" }, tone: "success" }])
    assert.strictEqual(window.location.hash, "")
  })

  it("opens the session when its composer is not there, then tells it once", async () => {
    reached = false
    await press()
    assert.strictEqual(window.location.hash, "#/sessions/s1")
    await later(500)
    assert.strictEqual(told, 0)
    reached = true
    await later(3_000)
    assert.lengthOf(inserted, 1)
    assert.strictEqual(told, 1)
  })

  it("says that it could not, and stops", async () => {
    reached = false
    await press()
    await later(4_000)
    assert.deepStrictEqual(toasts, [{ title: { literal: "not told" }, tone: "danger" }])
    reached = true
    await later(4_000)
    assert.lengthOf(inserted, 0)
    assert.strictEqual(told, 0)
  })
})
