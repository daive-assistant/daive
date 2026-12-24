import { DEFAULT_PREFERENCES, literal, type PluginSettingsState } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { pluginChanges, preferenceChanges } from "../../../src/server/dave/domain/settings.ts"

describe("preferenceChanges", () => {
  it("changes the keys given of a group, and keeps the others", () => {
    const { patch, changes, mine } = preferenceChanges(DEFAULT_PREFERENCES, {
      theme: "dark",
      sessions: { model: "opus", atOnce: DEFAULT_PREFERENCES.sessions.atOnce },
    })
    expect(patch).toEqual({
      theme: "dark",
      sessions: { ...DEFAULT_PREFERENCES.sessions, model: "opus" },
    })
    expect(changes).toEqual([
      { name: "theme", before: "system", after: "dark" },
      { name: "sessions.model", before: null, after: "opus" },
    ])
    expect(mine).toEqual([])
  })

  it("leaves me the mode Claude works in, however it is given", () => {
    const given = { sessions: { permissionMode: "auto" } }
    expect(preferenceChanges(DEFAULT_PREFERENCES, given).mine).toEqual(["sessions.permissionMode"])
  })
})

describe("pluginChanges", () => {
  const state: PluginSettingsState = {
    plugin: "forge",
    fields: [
      { type: "toggle", name: "writes", label: literal("Writes"), default: false },
      { type: "secret", name: "token", label: literal("Token") },
      { type: "origins", name: "trusted", label: literal("Trusted") },
      { type: "text", name: "url", label: literal("URL") },
    ],
    values: { writes: false, url: "https://a.test" },
    fixed: ["url"],
    secrets: {},
    hasCheck: false,
    issues: [],
  }

  it("says what changes, and what only I may change", () => {
    expect(pluginChanges(state, { writes: true })).toEqual({
      changes: [{ name: "writes", before: false, after: true }],
      mine: [],
    })
    expect(
      pluginChanges(state, { token: "x", trusted: ["https://b.test"], url: "y" }).mine,
    ).toEqual(["token", "trusted", "url"])
  })
})
