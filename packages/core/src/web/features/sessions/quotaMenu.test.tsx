// @vitest-environment happy-dom
import { type QuotaView, QuotaWindow } from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { QuotaMenu } from "./components/QuotaMenu.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

afterEach(cleanup)

const window = (kind: QuotaWindow["kind"], utilization: number, model: string | null = null) =>
  new QuotaWindow({ kind, model, utilization, resetsAt: null })

const view = (windows: ReadonlyArray<QuotaWindow>): QuotaView => ({
  windows,
  readAt: 0,
  forecast: null,
  spend: [],
  outside: false,
})

const ringOf = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>("[data-testid=quota-ring]")

describe("my Claude quotas", () => {
  it("rings the week, names every window, and opens them all", async () => {
    const fake = makeFakeDaive()
    const { container } = await mountOn(fake, <QuotaMenu />)
    await fake.emit(
      "WatchQuota",
      view([window("session", 12), window("week", 64), window("model", 91, "Fable")]),
    )
    const ring = ringOf(container)
    assert.strictEqual(ring?.textContent, "64")
    const name = ring?.getAttribute("aria-label") ?? ""
    for (const said of ["12%", "64%", "Fable week: 91%"]) assert.include(name, said)

    await act(async () => ring?.click())
    await settle()
    const meters = [...document.querySelectorAll("[role=dialog] meter")]
    assert.deepStrictEqual(
      meters.map((meter) => meter.getAttribute("aria-label")),
      ["5-hour session", "Week, all models", "Fable week"],
    )
  })

  it("shows nothing when the limits do not apply", async () => {
    const fake = makeFakeDaive()
    const { container } = await mountOn(fake, <QuotaMenu />)
    await fake.emit("WatchQuota", view([]))
    assert.isNull(ringOf(container))
  })
})
