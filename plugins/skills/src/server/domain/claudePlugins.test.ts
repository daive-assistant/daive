import { describe, expect, it } from "vitest"
import { installedPlugins, jsonOf, pluginNameOfId } from "./claudePlugins.ts"

describe("installedPlugins", () => {
  const installed = {
    version: 2,
    plugins: {
      "tools@market": [{ scope: "user", installPath: "/c/tools/1.0" }],
      "off@market": [{ scope: "user", installPath: "/c/off/1.0" }],
      "theirs@market": [{ scope: "project", projectPath: "/p", installPath: "/c/theirs" }],
      "both@market": [
        { scope: "project", projectPath: "/p", installPath: "/c/both/1" },
        { scope: "user", installPath: "/c/both/2" },
      ],
    },
  }

  it("gives those installed for me and not turned off", () => {
    expect(installedPlugins(installed, { enabledPlugins: { "off@market": false } })).toEqual([
      { id: "both@market", directory: "/c/both/2" },
      { id: "tools@market", directory: "/c/tools/1.0" },
    ])
  })

  it("reads the older list, one install per plugin", () => {
    const older = { version: 1, plugins: { "a@m": { installPath: "/c/a" } } }
    expect(installedPlugins(older, null)).toEqual([{ id: "a@m", directory: "/c/a" }])
  })

  it("reads nothing from what is not a list of plugins", () => {
    for (const other of [null, [], "x", { plugins: [] }, { plugins: { "a@m": [{}] } }]) {
      expect(installedPlugins(other, null)).toEqual([])
    }
    const relative = { plugins: { "a@m": [{ scope: "user", installPath: "../a" }] } }
    expect(installedPlugins(relative, null)).toEqual([])
    expect(jsonOf("{ half")).toBeNull()
  })

  it("names a plugin by the start of its id", () => {
    expect(pluginNameOfId("tools@market")).toBe("tools")
    expect(pluginNameOfId("tools")).toBe("tools")
  })
})
