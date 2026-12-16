import { describe, expect, it } from "vitest"
import { checkTone } from "./connection.ts"
import { addItems, itemsOf } from "./listItems.ts"
import { browseTarget, crumbsOf, filterEntries, parentOf } from "./path.ts"
import { controlOf, type FieldDescriptor, groupFields, numberOf, shownValue } from "./schema.ts"

const text = (name: string, extra: Partial<FieldDescriptor> = {}): FieldDescriptor =>
  ({ kind: "text", name, label: name, required: false, ...extra }) as FieldDescriptor

describe("schema descriptors", () => {
  it("draws each kind with its control", () => {
    const base = { name: "x", label: "x", required: false }
    expect(controlOf({ ...base, kind: "branch" })).toBe("input")
    expect(controlOf({ ...base, kind: "markdown" })).toBe("textarea")
    expect(controlOf({ ...base, kind: "toggle" })).toBe("switch")
    expect(controlOf({ ...base, kind: "list", item: "branch" })).toBe("chips")
    expect(controlOf({ ...base, kind: "pick", options: [], many: true })).toBe("checklist")
    expect(controlOf({ ...base, kind: "pick", options: [], many: false })).toBe("radio")
    expect(controlOf({ ...base, kind: "path", directory: true })).toBe("path")
  })

  it("puts the fields of no group first, then each group, its advanced fields apart", () => {
    const groups = groupFields([
      text("host", { group: "Connexion" }),
      text("name"),
      text("timeout", { group: "Connexion", advanced: true }),
      text("labels", { group: { key: "plugin.labels" } }),
      text("token", { group: "Connexion" }),
    ])
    expect(
      groups.map((group) => [
        group.title,
        group.fields.map((field) => field.name),
        group.advanced.map((field) => field.name),
      ]),
    ).toEqual([
      [undefined, ["name"], []],
      ["Connexion", ["host", "token"], ["timeout"]],
      [{ key: "plugin.labels" }, ["labels"], []],
    ])
  })

  it("shows a missing or mistyped value as the control's empty value", () => {
    const base = { name: "x", label: "x", required: false }
    expect(shownValue({ ...base, kind: "toggle" }, "yes")).toBe(false)
    expect(shownValue({ ...base, kind: "number" }, 12)).toBe("12")
    expect(shownValue({ ...base, kind: "list", item: "text" }, ["a", 1, "b"])).toEqual(["a", "b"])
    expect(shownValue({ ...base, kind: "select", options: [] }, 3)).toBeNull()
    expect(shownValue({ ...base, kind: "text" }, undefined)).toBe("")
  })

  it("reads a typed number, a decimal comma included", () => {
    expect(numberOf("1,5")).toBe(1.5)
    expect(numberOf(" ")).toBeNull()
    expect(numberOf("abc")).toBeNull()
  })
})

describe("path helpers", () => {
  it("finds the parent of a path, none at a root", () => {
    expect(parentOf("~/code/api")).toBe("~/code")
    expect(parentOf("/Users/me/")).toBe("/Users")
    expect(parentOf("/Users")).toBe("/")
    expect(parentOf("~")).toBeNull()
    expect(parentOf("/")).toBeNull()
  })

  it("shows the folder being typed, filtered by the last part", () => {
    expect(browseTarget("")).toEqual({ dir: "~", filter: "" })
    expect(browseTarget("~/code/")).toEqual({ dir: "~/code", filter: "" })
    expect(browseTarget("~/code/ap")).toEqual({ dir: "~/code", filter: "ap" })
    expect(browseTarget("/Users/me")).toEqual({ dir: "/Users", filter: "me" })
  })

  it("cuts a path into the steps of a breadcrumb", () => {
    expect(crumbsOf("~/code/api")).toEqual([
      { label: "~", path: "~" },
      { label: "code", path: "~/code" },
      { label: "api", path: "~/code/api" },
    ])
    expect(crumbsOf("/Users/me").map((crumb) => crumb.path)).toEqual(["/", "/Users", "/Users/me"])
  })

  it("lists the entries that start with the filter first", () => {
    const entries = [{ name: "web-api" }, { name: "api" }, { name: "docs" }]
    expect(filterEntries(entries, "API").map((entry) => entry.name)).toEqual(["api", "web-api"])
  })
})

describe("list field", () => {
  it("splits typed or pasted text by commas and lines", () => {
    expect(itemsOf(" main, develop\nrelease/1 ,, ")).toEqual(["main", "develop", "release/1"])
  })

  it("adds new items once and stops at the first refused one", () => {
    const validate = (item: string) =>
      item.includes(" ") ? "Pas d'espace dans une branche." : null
    expect(addItems(["main"], "main, dev, bad name, next", validate)).toEqual({
      next: ["main", "dev"],
      refused: { item: "bad name", reason: "Pas d'espace dans une branche." },
    })
  })
})

describe("checkTone", () => {
  it("is danger when the test failed, waiting when a fact needs a look, success otherwise", () => {
    expect(checkTone({ ok: false, facts: [] })).toBe("danger")
    expect(checkTone({ ok: true, facts: [{ tone: "ok" }, { tone: "warn" }] })).toBe("waiting")
    expect(checkTone({ ok: true, facts: [{ tone: "ok" }, { tone: "neutral" }] })).toBe("success")
  })
})
