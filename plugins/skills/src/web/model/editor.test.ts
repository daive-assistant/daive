import { describe, expect, it } from "vitest"
import { MINE, NO_FIELDS } from "../../shared/skill.ts"
import { startingPointOf, startingPoints, startOf } from "../../shared/startingPoints.ts"
import {
  cleanFields,
  draftOf,
  editorIssues,
  folderOf,
  insertAt,
  isDirty,
  isPortable,
  stateOfDraft,
  stateOfNew,
  withName,
} from "./editor.ts"

const existing = {
  mode: "form" as const,
  previous: "standup",
  fields: { ...NO_FIELDS, name: "standup", description: "Mine." },
  body: "Do it.\n",
  raw: "",
}

describe("a draft's state", () => {
  it("opens as a form, as raw text when its front matter does not read", () => {
    const draft = {
      state: "valid",
      fields: { ...NO_FIELDS, name: "notes" },
      body: "Write.\n",
      text: "---\nname: notes\n---\nWrite.\n",
    } as unknown as Parameters<typeof stateOfDraft>[0]
    const form = stateOfDraft(draft)
    expect(form.mode).toBe("form")
    expect(form.previous).toBeNull()
    expect(form.fields.name).toBe("notes")
    expect(stateOfDraft({ ...draft, state: "invalid" }).mode).toBe("raw")
  })
})

describe("the skill editor's model", () => {
  it("saves a new skill in the folder of its name, a rename in the new one", () => {
    const fresh = stateOfNew({ ...NO_FIELDS, name: "deploy" }, "")
    expect(folderOf(fresh, fresh)).toBe("deploy")
    expect(folderOf(withName(existing, "daily"), existing)).toBe("daily")
    // A name the folder can't take keeps the folder.
    expect(folderOf(withName(existing, "Daily Notes"), existing)).toBe("standup")
    expect(folderOf(existing, existing)).toBe("standup")
  })

  it("leaves out what is empty, and tells a change", () => {
    const fields = cleanFields({
      ...NO_FIELDS,
      name: " x ",
      description: "  ",
      arguments: ["", "day "],
      metadata: [{ key: "", value: "v" }],
    })
    expect(fields.name).toBe("x")
    expect(fields.description).toBeNull()
    expect(fields.arguments).toEqual(["day"])
    expect(fields.metadata).toBeNull()
    expect(isDirty(existing, existing)).toBe(false)
    expect(isDirty({ ...existing, body: "Other.\n" }, existing)).toBe(true)
    expect(draftOf(existing, existing)._tag).toBe("Form")
  })

  it("follows the new name in what a starting point wrote", () => {
    const point = startingPointOf("manual")
    expect(point).toBeDefined()
    if (point === undefined) return
    const start = startOf(point, "my-skill")
    const state = withName(stateOfNew(start.fields, start.body), "triage")
    expect(state.body.startsWith("# triage\n")).toBe(true)
    expect(state.fields.description).toContain("/triage [target]")
  })

  it("starts every starting point with no problem", () => {
    for (const point of startingPoints()) {
      const start = startOf(point, "my-skill")
      const state = stateOfNew(start.fields, start.body)
      expect(editorIssues(state, state, MINE), point.id).toEqual([])
    }
  })

  it("knows a portable skill, and inserts at the cursor", () => {
    expect(isPortable({ ...NO_FIELDS, name: "x", description: "y", license: "MIT" })).toBe(true)
    expect(isPortable({ ...NO_FIELDS, name: "x", context: "fork" })).toBe(false)
    expect(insertAt("ab", 1, 1, "$0")).toEqual({ text: "a$0b", cursor: 3 })
  })
})
