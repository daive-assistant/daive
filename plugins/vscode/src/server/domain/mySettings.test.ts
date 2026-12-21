import { describe, expect, it } from "@effect/vitest"
import { BESIDE_DEFAULTS } from "./args.ts"
import { fixedKeysOf, machineDefaultsOf, userFoldersOf } from "./mySettings.ts"

describe("fixedKeysOf", () => {
  it("names the settings a file with comments and trailing commas fixes", () => {
    const text = `{
  // I like it plain
  "workbench.startupEditor": "welcomePage",
  "editor.fontSize": 14,
}`
    expect(fixedKeysOf(text)).toEqual(["workbench.startupEditor", "editor.fontSize"])
  })

  it("names nothing for what is not a map of settings", () => {
    expect(fixedKeysOf("[1, 2]")).toEqual([])
    expect(fixedKeysOf("not json")).toEqual([])
    expect(fixedKeysOf("")).toEqual([])
  })
})

describe("machineDefaultsOf", () => {
  it("keeps Daive's defaults, except the keys my settings fix", () => {
    const kept = machineDefaultsOf(BESIDE_DEFAULTS, ["workbench.startupEditor", "editor.fontSize"])
    expect(kept).not.toHaveProperty("workbench.startupEditor")
    expect(kept).toHaveProperty("window.autoDetectColorScheme", true)
    expect(kept).toHaveProperty("chat.disableAIFeatures", true)
  })

  it("keeps all of them when my settings fix none", () => {
    expect(machineDefaultsOf(BESIDE_DEFAULTS, [])).toEqual(BESIDE_DEFAULTS)
  })
})

describe("userFoldersOf", () => {
  it("looks under the home, on macOS then on Linux", () => {
    expect(userFoldersOf("code", "/home/me")).toEqual([
      "/home/me/Library/Application Support/Code/User",
      "/home/me/.config/Code/User",
    ])
    expect(userFoldersOf("code-insiders", "/home/me/")[1]).toBe(
      "/home/me/.config/Code - Insiders/User",
    )
  })

  it("looks nowhere without an absolute home", () => {
    expect(userFoldersOf("code", undefined)).toEqual([])
    expect(userFoldersOf("code", "relative")).toEqual([])
  })
})
