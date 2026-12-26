import {
  askOrAuto,
  literal,
  type PermissionGroup,
  type PermissionHolder,
  type PluginSettingsState,
  type Text,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  commonValue,
  countsOf,
  filterSections,
  type PermissionSection,
  sectionOfGroup,
  settableTogether,
  settingRows,
} from "./sections.ts"

const words = {
  show: (text: Text) => ("literal" in text ? text.literal : text.key),
  pluginName: (plugin: string) => plugin.toUpperCase(),
}

const write = (id: string, auto: boolean) =>
  askOrAuto({ id, label: literal(id.replace("_", " ")), auto })

const holder = (
  id: string,
  permissions: PermissionHolder["permissions"],
  review?: string,
): PermissionHolder => ({
  id,
  label: literal(id),
  digest: id,
  permissions,
  ...(review === undefined ? {} : { review: literal(review) }),
})

const GROUP: PermissionGroup = {
  owner: "probe",
  book: "scripts",
  label: literal("Scripts"),
  help: literal("What each writes."),
  holders: [
    holder("tidy", [write("add_labels", true), write("comment", false)]),
    holder("ask-all", [write("comment", false)]),
    holder("pulled", [write("comment", true)], "Changed."),
    holder("reads", []),
  ],
}

const titles = (sections: ReadonlyArray<PermissionSection>) =>
  sections.map((section) => section.rows.map((row) => row.title))

describe("the sections of the permissions", () => {
  const section = sectionOfGroup(GROUP, words)

  it("list what acts, what waits for me first, and count what does nothing outside", () => {
    assert.deepStrictEqual(titles([section]), [["pulled", "ask-all", "tidy"]])
    assert.strictEqual(section.quiet, 1)
    assert.strictEqual(section.plugin, "probe")
  })

  it("count as acting alone only what does now: not one that waits for my review", () => {
    assert.deepStrictEqual(countsOf([section]), { all: 3, alone: 1, review: 1 })
    assert.deepStrictEqual(titles(filterSections([section], { query: "", keep: "alone" })), [
      ["tidy"],
    ])
    assert.deepStrictEqual(titles(filterSections([section], { query: "", keep: "review" })), [
      ["pulled"],
    ])
  })

  it("are searched by name, and by what they do, which then opens", () => {
    const found = (query: string) => filterSections([section], { query, keep: "all" })
    assert.deepStrictEqual(titles(found("Labels")), [["tidy"]])
    const [byWrite] = found("labels")[0]?.rows ?? []
    assert.isTrue(byWrite?.body.kind === "holder" && byWrite.body.found)
    const [byName] = found("tidy")[0]?.rows ?? []
    assert.isFalse(byName?.body.kind === "holder" && byName.body.found)
    assert.deepStrictEqual(titles(found("scripts tidy")), [["tidy"]])
    assert.deepStrictEqual(found("nothing"), [])
  })

  it("set together what may be, and say the one value they have", () => {
    const [tidy, asks] = GROUP.holders
    if (tidy === undefined || asks === undefined) throw new Error("no holder")
    assert.lengthOf(settableTogether(tidy), 2)
    assert.isNull(commonValue(tidy.permissions))
    assert.strictEqual(commonValue(asks.permissions), "ask")
    const locked = { ...write("send", true), locked: literal("The vault decides.") }
    assert.deepStrictEqual(settableTogether(holder("one", [locked])), [])
    const plan = { value: "plan", label: literal("Plan"), alone: false }
    const other = { ...write("edit", false), options: [...write("edit", false).options, plan] }
    assert.deepStrictEqual(settableTogether(holder("mixed", [write("comment", false), other])), [])
  })
})

describe("the settings that are permissions", () => {
  const tab: PluginSettingsState = {
    plugin: "probe",
    fields: [
      {
        type: "toggle",
        name: "allowWrites",
        label: literal("Write"),
        default: false,
        permission: true,
      },
      { type: "toggle", name: "compact", label: literal("Compact"), default: false },
      { type: "origins", name: "trusted", label: literal("Trusted") },
      {
        type: "select",
        name: "mode",
        label: literal("Mode"),
        default: "default",
        permission: true,
        options: [{ value: "acceptEdits", label: literal("Accept edits") }],
      },
    ],
    values: { allowWrites: true, compact: true, trusted: [], mode: "acceptEdits" },
    fixed: [],
    secrets: {},
    hasCheck: false,
    issues: [],
  }

  it("are those that say so and the addresses I trust; an allowed write still asks", () => {
    assert.deepStrictEqual(
      settingRows([tab], words).map((row) => [row.key, row.title, row.alone]),
      [
        ["probe.allowWrites", "PROBE", false],
        ["probe.trusted", "PROBE", false],
        ["probe.mode", "PROBE", true],
      ],
    )
    const trusting = { ...tab, values: { ...tab.values, trusted: ["https://a.test"] } }
    assert.isTrue(settingRows([trusting], words)[1]?.alone)
  })
})
