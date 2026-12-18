import { describe, expect, it } from "vitest"
import { literal } from "../i18n/index.ts"
import { definePlugin } from "./handle.ts"
import { setting, valuesOf } from "./settings.ts"

const label = literal("A setting")

const Plugin = definePlugin("probe", {
  settings: {
    url: setting.url({ label, required: true }),
    token: setting.secret({ label, required: true }),
    name: setting.text({ label }),
    word: setting.text({ label, default: "Hello" }),
    every: setting.number({ label, default: 60, min: 15, max: 3600, step: 1 }),
    ratio: setting.number({ label, default: 0.5, min: 0, max: 1, step: 0.1 }),
    queries: setting.list({ label, default: ["mine"] }),
    writes: setting.toggle({ label, default: false }),
    impact: setting.select({
      label,
      options: [
        { value: "minor", label },
        { value: "major", label },
      ],
      default: "minor",
    }),
    folder: setting.path({ label, directory: true }),
  },
})

describe("definePlugin", () => {
  it("declares its settings to the core as fields, in order, each named by its key", () => {
    expect(Plugin.declared.settings.map((field) => [field.name, field.type])).toEqual([
      ["url", "text"],
      ["token", "secret"],
      ["name", "text"],
      ["word", "text"],
      ["every", "number"],
      ["ratio", "number"],
      ["queries", "list"],
      ["writes", "toggle"],
      ["impact", "select"],
      ["folder", "path"],
    ])
    expect(Plugin.declared.settings[0]).toEqual({
      type: "text",
      name: "url",
      label,
      required: true,
      format: "url",
    })
  })

  it("gives each setting a reference of its plugin, by name", () => {
    expect(Plugin.id).toBe("probe")
    expect(Plugin.settings.token).toEqual({ _tag: "SecretRef", plugin: "probe", name: "token" })
    expect(Plugin.settings.every._tag).toBe("SettingRef")
    expect(Plugin.settings.every.name).toBe("every")
    expect(definePlugin("bare", {}).declared.settings).toEqual([])
  })
})

describe("valuesOf", () => {
  it("fills the defaults of what was never saved, leaves the secrets out", () => {
    expect(valuesOf(Plugin.settings, {})).toEqual({
      url: null,
      name: null,
      word: "Hello",
      every: 60,
      ratio: 0.5,
      queries: ["mine"],
      writes: false,
      impact: "minor",
      folder: null,
    })
  })

  it("trims a text, reads an empty one as its default, an address only when it is http(s)", () => {
    const read = (raw: Record<string, unknown>) => valuesOf(Plugin.settings, raw)
    expect(
      read({ url: " https://gitlab.example.com ", name: "  Ada ", word: "   " }),
    ).toMatchObject({ url: "https://gitlab.example.com", name: "Ada", word: "Hello" })
    expect(read({ url: "ftp://gitlab.example.com" }).url).toBeNull()
    expect(read({ url: "not an address" }).url).toBeNull()
    expect(read({ name: 42, folder: " /tmp/work " })).toMatchObject({
      name: null,
      folder: "/tmp/work",
    })
  })

  it("keeps a number within its bounds, whole when its step is, its default when it is none", () => {
    const every = (raw: unknown) => valuesOf(Plugin.settings, { every: raw }).every
    expect(every(5)).toBe(15)
    expect(every(99_999)).toBe(3600)
    expect(every(90.6)).toBe(91)
    expect(every(Number.NaN)).toBe(60)
    expect(every("90")).toBe(60)
    expect(valuesOf(Plugin.settings, { ratio: 0.25 }).ratio).toBe(0.25)
  })

  it("trims a list, leaves its empty and repeated items out, its default when it is not one", () => {
    const queries = (raw: unknown) => valuesOf(Plugin.settings, { queries: raw }).queries
    expect(queries([" a ", "", "b", "a", "  "])).toEqual(["a", "b"])
    expect(queries([])).toEqual([])
    expect(queries(["a", 3])).toEqual(["mine"])
    expect(queries("a")).toEqual(["mine"])
  })

  it("reads a toggle as a boolean and a choice among its options, else their defaults", () => {
    const read = (raw: Record<string, unknown>) => valuesOf(Plugin.settings, raw)
    expect(read({ writes: true, impact: "major" })).toMatchObject({ writes: true, impact: "major" })
    expect(read({ writes: "yes", impact: "severe" })).toMatchObject({
      writes: false,
      impact: "minor",
    })
  })
})
