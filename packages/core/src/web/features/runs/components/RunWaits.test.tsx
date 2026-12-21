// @vitest-environment happy-dom
import { coreCatalogs, literal, type Run, type Wait } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { DaiveClient, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { RunsWebMessages } from "../messages.ts"
import { RunWaits } from "./RunWaits.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  RunsWebMessages,
]) {
  catalogs.register(catalog)
}

const roots = new Set<Root>()

afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const settle = () =>
  act(async () => {
    for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 0))
  })

const ASK: Wait = {
  _tag: "Ask",
  id: "ask:budget",
  since: 1,
  form: {
    title: literal("Over budget: go on?"),
    show: { value: "Spent **4 dollars**", trust: "outside" },
    fields: [{ name: "note", type: "string", label: literal("Note"), required: false }],
    choices: [
      { name: "raise", label: literal("Raise it") },
      { name: "stop", label: literal("Stop") },
    ],
  },
  answer: null,
}

const CONFIRM: Wait = {
  _tag: "Confirm",
  id: "confirm:1",
  since: 2,
  preview: {
    operation: "gitlab.post_review",
    label: literal("Post a review"),
    target: null,
    text: null,
    facts: [],
  },
  allow: null,
  deny: null,
}

/** A run as `WatchRun` sends it: only what the cards read matters here. */
const run = (waits: ReadonlyArray<Wait>): Run =>
  ({
    id: "r",
    subject: { kind: "workflow", name: "fix" },
    label: literal("Fix"),
    status: "waiting",
    waits,
    waitingForMe: true,
  }) as unknown as Run

/** The cards of `run` on a fake server that keeps every call, and answers it at once. */
const mount = async (watched: Run, calls: Array<{ tag: string; payload: unknown }>) => {
  const client = (tag: string, payload: unknown) => {
    if (tag === "WatchRun") return Stream.concat(Stream.make(watched), Stream.never)
    if (tag.startsWith("Watch")) return Stream.never
    calls.push({ tag, payload })
    return Effect.void
  }
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={
          [
            [
              DaiveClient.runtime.layer,
              Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
            ],
          ] as never
        }
      >
        <I18nProvider language="en" registry={catalogs}>
          <RunWaits run="r" />
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return container
}

const press = async (element: Element, key: string) => {
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  })
  await settle()
}

describe("Host.RunWaits", () => {
  it("draws a question and a write that waits for my yes; a digit answers the question", async () => {
    const calls: Array<{ tag: string; payload: unknown }> = []
    const container = await mount(run([ASK, CONFIRM]), calls)
    const ask = container.querySelector('[data-testid="run-ask"]')
    expect(ask?.textContent).toContain("Over budget: go on?")
    expect(ask?.textContent).toContain("Written outside")
    expect(ask?.querySelector("strong")?.textContent).toBe("4 dollars")
    expect(ask?.textContent).toContain("Raise it")
    expect(container.querySelector('[data-testid="run-confirm"]')?.textContent).toContain(
      "Post a review",
    )

    // A digit typed in a field is text, not a choice.
    const field = ask?.querySelector("input")
    expect(field).not.toBeNull()
    if (field) await press(field, "1")
    expect(calls).toEqual([])

    if (ask) await press(ask, "2")
    expect(calls).toEqual([
      {
        tag: "AnswerWait",
        payload: {
          run: "r",
          wait: "ask:budget",
          answer: { _tag: "Ask", choice: "stop", values: {} },
        },
      },
    ])
  })

  it("answers a write with its button, as a Confirm", async () => {
    const calls: Array<{ tag: string; payload: unknown }> = []
    const container = await mount(run([CONFIRM]), calls)
    const send = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("Send") === true,
    )
    await act(async () => send?.click())
    await settle()
    expect(calls).toEqual([
      {
        tag: "AnswerWait",
        payload: { run: "r", wait: "confirm:1", answer: { _tag: "Confirm", allow: true } },
      },
    ])
  })

  it("draws nothing for a run that asks nothing, and a question answered as answered", async () => {
    const empty = await mount(run([]), [])
    expect(empty.querySelector('[data-testid="run-waits"]')).toBeNull()
    document.body.innerHTML = ""
    const answered = await mount(run([{ ...ASK, answer: { choice: "raise", values: {} } }]), [])
    expect(answered.querySelector('[data-testid="run-ask"]')?.textContent).toContain(
      "Answered: the run goes on with it.",
    )
    expect(answered.querySelectorAll("button")).toHaveLength(0)
  })
})
