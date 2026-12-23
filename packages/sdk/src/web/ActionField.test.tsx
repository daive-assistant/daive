// @vitest-environment happy-dom
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import {
  type ActionValue,
  coreCatalogs,
  type EventKind,
  type Launchable,
  literal,
} from "../contracts/index.ts"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { componentsCatalogs } from "../ui/index.ts"
import { ActionField } from "./ActionField.tsx"
import { sdkWebCatalogs } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs]) {
  catalogs.register(catalog)
}

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const TELL: Launchable = {
  subject: { kind: "script", name: "tell" },
  digest: "d",
  label: literal("Tell me"),
  description: literal("Tells me."),
  inputs: [{ name: "branch", type: "string", label: literal("Branch") }],
  outputs: [],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "read",
  issues: [],
}

const BUILD: EventKind = {
  name: "custom.build_finished",
  owner: "custom",
  label: literal("Build finished"),
  description: "",
  data: { record: { ref: "string", failures: "number" } },
  version: 1,
}

/** The field on `value`, its events those of `events`; what it holds now is in `held`. */
const show = async (value: ActionValue, events: ReadonlyArray<EventKind>) => {
  const held: { now: ActionValue } = { now: value }
  const Held = () => {
    const [now, set] = useState(value)
    held.now = now
    return (
      <ActionField
        value={now}
        onChange={set}
        launchables={[TELL]}
        failed={false}
        entities={[null]}
        events={events}
        hasEvents
        issues={[]}
        kindLabel={(kind) => kind}
      />
    )
  }
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  roots.add(root)
  await act(async () =>
    root.render(
      <I18nProvider language="en" registry={catalogs}>
        <Held />
      </I18nProvider>,
    ),
  )
  return held
}

const click = (found: Element | null | undefined) =>
  act(async () => {
    if (found === null || found === undefined) throw new Error("not there")
    ;(found as HTMLElement).click()
  })

const picker = () => document.querySelector('[aria-label="Field of the event for Branch"]')

describe("an input taken from the event", () => {
  const value: ActionValue = { subject: TELL.subject, inputs: {}, inputsFrom: {} }

  it("is picked among the fields that fit it", async () => {
    const held = await show(value, [BUILD])
    await click(picker())
    const options = [...document.querySelectorAll('[role="option"]')]
    const words = options.map((one) => one.textContent ?? "")
    expect(words.some((one) => one.includes("ref"))).toBe(true)
    // A number is no text: it would not fit.
    expect(words.some((one) => one.includes("failures"))).toBe(false)
    await click(options.find((one) => one.textContent?.includes("ref")))
    expect(held.now.inputsFrom).toEqual({ branch: "ref" })
  })

  it("is not offered without an event, and still shown once its field is gone", async () => {
    await show(value, [])
    expect(picker()).toBeNull()
    await show({ ...value, inputsFrom: { branch: "gone" } }, [BUILD])
    expect(picker()?.textContent).toContain("gone")
  })
})
