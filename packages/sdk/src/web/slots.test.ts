import { describe, expect, it } from "vitest"
import type { IconComponent, WebPlugin } from "./plugin.ts"
import { type LoadedPlugin, lookSlotsOf } from "./slots.tsx"

const Icon: IconComponent = () => null

const plugin = (id: string, web: Omit<WebPlugin, "id">): LoadedPlugin => ({
  id,
  name: id,
  web: { ...web, id },
})

describe("lookSlotsOf", () => {
  it("keeps the target looks of a plugin's own kinds and tells the others", () => {
    const told: Array<string> = []
    const { targetLooks } = lookSlotsOf(
      [
        plugin("forge", {
          targetLooks: { "forge.merge_request": { icon: Icon }, "tracker.issue": { icon: Icon } },
        }),
      ],
      (message) => told.push(message),
    )
    expect([...targetLooks.keys()]).toEqual(["forge.merge_request"])
    expect(targetLooks.get("forge.merge_request")?.plugin).toBe("forge")
    expect(told).toEqual([
      'The plugin forge gives the target look "tracker.issue", outside its namespace: left out.',
    ])
  })

  it("keeps an action kind's look for the first plugin that gives one", () => {
    const told: Array<string> = []
    const { actionLooks } = lookSlotsOf(
      [
        plugin("agents", { actionLooks: { agent: { icon: Icon, tint: "violet" } } }),
        plugin("other", { actionLooks: { agent: { icon: Icon }, check: { icon: Icon } } }),
      ],
      (message) => told.push(message),
    )
    expect([...actionLooks.entries()].map(([kind, { plugin }]) => [kind, plugin])).toEqual([
      ["agent", "agents"],
      ["check", "other"],
    ])
    expect(actionLooks.get("agent")?.value.tint).toBe("violet")
    expect(told).toHaveLength(1)
  })

  it("gives empty maps when no plugin gives a look", () => {
    const { targetLooks, actionLooks } = lookSlotsOf([plugin("quiet", {})], () => undefined)
    expect(targetLooks.size).toBe(0)
    expect(actionLooks.size).toBe(0)
  })
})
