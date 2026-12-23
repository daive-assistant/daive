import {
  type CatalogSnapshot,
  DEFAULT_LATE,
  literal,
  type Value,
  type Workspace,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { ScheduleDocument } from "../../shared/document.ts"
import { sentenceOf } from "../../shared/sentence.ts"
import {
  copyOf,
  draftOf,
  editorIssues,
  emptyDocument,
  isDirty,
  isFilled,
  isOnce,
  SECTIONS,
  STEP_IDS,
  STEPS,
  savedOf,
  sectionOf,
  stepOf,
  withAction,
  withLate,
  withSentence,
} from "./editor.ts"

const NOW = Date.parse("2026-12-22T10:00:00Z")
const api = { id: "api", name: "api", remote: null } as unknown as Workspace
const web = { id: "web", name: "web", remote: null } as unknown as Workspace

const DOCUMENT: ScheduleDocument = {
  version: 1,
  label: "Digest",
  when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
  action: "session:new",
  inputs: { message: "Say what merged." },
  workspace: { repo: null, name: "api" },
}

const read = (text: string) =>
  sentenceOf(text, { launchables: [], workspaces: [api], now: NOW, zone: "UTC" })

const sections = (document: ScheduleDocument) =>
  editorIssues(document, null, "UTC", NOW).map(sectionOf)

describe("the editor of a schedule", () => {
  it("shows every section in one step, and only one", () => {
    const shown = STEP_IDS.flatMap((step): ReadonlyArray<string> => STEPS[step])
    expect(shown.toSorted()).toEqual([...SECTIONS].toSorted())
    for (const section of SECTIONS) expect(STEPS[stepOf(section)]).toContain(section)
  })

  it("starts with nothing to run, in my only workspace", () => {
    expect(emptyDocument([api]).workspace?.name).toBe("api")
    expect(emptyDocument([api, web]).workspace).toBeUndefined()
    const empty = emptyDocument([])
    expect(isFilled(empty, "identity", false)).toBe(false)
    expect(isFilled(empty, "what", false)).toBe(false)
    expect(isFilled(empty, "where", false)).toBe(false)
    expect(isFilled(empty, "when", false)).toBe(true)
  })

  it("puts what is missing in its section", () => {
    expect(new Set(sections(emptyDocument([])))).toEqual(new Set(["identity", "what", "where"]))
    expect(sections(DOCUMENT)).toEqual([])
  })

  it("asks for no workspace when its action needs none, and saves none", () => {
    const catalog = {
      launchables: [
        {
          subject: { kind: "script", name: "count" },
          inputs: [],
          bindings: [],
          placement: { _tag: "NoWorkspace" },
          issues: [],
        },
      ],
      actionKinds: [],
    } as unknown as CatalogSnapshot
    const { workspace: _, ...document } = { ...DOCUMENT, action: "script:count", inputs: {} }
    expect(editorIssues(document, catalog, "UTC", NOW)).toEqual([])
    expect(isFilled(document, "where", true)).toBe(true)
    expect(savedOf({ ...DOCUMENT, label: " Digest " }, true)).not.toHaveProperty("workspace")
    expect(savedOf({ ...DOCUMENT, label: " Digest " }, false)).toEqual(DOCUMENT)
  })

  it("says an object given to its action with a field still empty", () => {
    const person = {
      name: "person",
      label: literal("Person"),
      type: { record: { city: "string" }, required: ["city"] },
    } as const
    const catalog = {
      launchables: [
        { subject: { kind: "script", name: "greet" }, inputs: [person], bindings: [], issues: [] },
      ],
      actionKinds: [],
    } as unknown as CatalogSnapshot
    const at = (value: Value) =>
      editorIssues(
        { ...DOCUMENT, action: "script:greet", inputs: { person: value } },
        catalog,
        "UTC",
        NOW,
      ).map(sectionOf)
    expect(at({})).toEqual(["what"])
    expect(at({ city: "Paris" })).toEqual([])
  })

  it("tells a one-time run apart: it is a launch, not a schedule", () => {
    const once = { ...DOCUMENT, when: { _tag: "Once", at: NOW + 3_600_000 } } as const
    expect(editorIssues(once, null, "UTC", NOW).map(isOnce)).toEqual([true])
  })

  it("fills the form with a sentence, and keeps what the sentence does not say", () => {
    const filled = withSentence(
      emptyDocument([]),
      read("every friday at 17:00, list what I left in api"),
      [api],
    )
    expect(filled).toMatchObject({
      label: "List what I left",
      when: { _tag: "Days", days: ["fri"], at: ["17:00"] },
      action: "session:new",
      inputs: { message: "list what I left" },
      workspace: { name: "api" },
    })
    const moved = withSentence(DOCUMENT, read("every friday at 17:00"), [api])
    expect(moved.when).toEqual({ _tag: "Days", days: ["fri"], at: ["17:00"] })
    expect([moved.action, moved.inputs]).toEqual([DOCUMENT.action, DOCUMENT.inputs])
  })

  it("drops the values of an action for another's, and keeps them for the same", () => {
    expect(withAction(DOCUMENT, { kind: "session", name: "new" })).toBe(DOCUMENT)
    expect(withAction(DOCUMENT, { kind: "agent", name: "tidy" })).toMatchObject({
      action: "agent:tidy",
      inputs: {},
    })
  })

  it("leaves the default for a missed time out of a file that did not say it", () => {
    expect(withLate(DOCUMENT, DEFAULT_LATE, DOCUMENT)).toEqual(DOCUMENT)
    const skip = withLate(DOCUMENT, { run: "skip", within: null }, DOCUMENT)
    expect(skip.late).toEqual({ run: "skip", within: null })
    expect(withLate(skip, DEFAULT_LATE, skip).late).toEqual(DEFAULT_LATE)
  })

  it("knows what I changed, and cuts a copy's name to what a label holds", () => {
    const draft = draftOf(DOCUMENT, "abc")
    expect(isDirty(draft)).toBe(false)
    expect(isDirty({ ...draft, document: { ...DOCUMENT, label: "Other" } })).toBe(true)
    expect(copyOf(DOCUMENT, "x".repeat(200)).label).toHaveLength(80)
  })
})
