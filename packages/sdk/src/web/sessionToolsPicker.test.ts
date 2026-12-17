import { describe, expect, it } from "vitest"
import type { SessionToolInfo } from "../contracts/index.ts"
import { pickableTools, toggledTools, toolMatches } from "./SessionToolsPicker.tsx"

const tool = (over: Partial<SessionToolInfo>): SessionToolInfo => ({
  id: "acme.lint",
  name: "acme_lint",
  plugin: "acme",
  label: { literal: "Lint" },
  description: "Runs the linter.",
  writes: false,
  offered: true,
  everywhere: false,
  ...over,
})

describe("the session tools picker", () => {
  it("lists what an action may give, and what every session has", () => {
    const tools = [
      tool({}),
      tool({ id: "acme.memory", offered: false, everywhere: true }),
      tool({ id: "acme.internal", offered: false }),
    ]
    expect(pickableTools(tools).map((one) => one.id)).toEqual(["acme.lint", "acme.memory"])
  })

  it("turns a tool on and off, keeping the ids it does not know in their order", () => {
    const selected = ["forge.read_mr", "acme.lint"]
    expect(toggledTools(selected, "acme.post", true)).toEqual([...selected, "acme.post"])
    expect(toggledTools(selected, "acme.lint", true)).toBe(selected)
    expect(toggledTools(selected, "acme.lint", false)).toEqual(["forge.read_mr"])
  })

  it("matches its words, id and plugin, accents aside", () => {
    expect(toolMatches(tool({}), "Lint", "linter")).toBe(true)
    expect(toolMatches(tool({}), "Vérifier", "verifier acme")).toBe(true)
    expect(toolMatches(tool({}), "Lint", "deploy")).toBe(false)
    expect(toolMatches(tool({}), "Lint", "  ")).toBe(true)
  })
})
