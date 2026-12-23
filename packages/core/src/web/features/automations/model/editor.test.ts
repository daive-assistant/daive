import {
  type AloneSight,
  aloneSightOf,
  type EventKind,
  type InputSpec,
  type Launchable,
  literal,
  type Rule,
  type RuleView,
  seenOf,
  type Value,
  type Workspace,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  type Editing,
  type EditorContext,
  editingOf,
  editorIssues,
  entitiesOf,
  entityKindsOf,
  fixedControlOf,
  inputOriginOf,
  isDirty,
  NEW_RULE_ID,
  NEW_SCHEDULE,
  newEditing,
  newRuleId,
  newRuleRouteOn,
  offeredLaunchables,
  replaySpecOf,
  SECTIONS,
  STEP_IDS,
  STEPS,
  saveStartOf,
  specOf,
  specOfRule,
  startOf,
  startValueOf,
  stepOf,
  waitsOf,
  watchesUntargeted,
  withEventNames,
  withEventWhere,
  withInput,
  withoutInput,
  withQuiet,
  withSubject,
  worksNowhere,
} from "./editor.ts"

const MR = "forge.merge_request"
const FAILED = "forge.merge_request.pipelineFailed"
const RUN_FAILED = "core.run.failed"

const kind = (name: string, entity?: string): EventKind => ({
  name,
  owner: name.split(".")[0] ?? name,
  label: literal(name),
  description: name,
  data: { record: { pipeline: { choice: ["failed", "success"] }, mine: "boolean" } },
  ...(entity === undefined ? {} : { entity }),
  version: 1,
})

const kinds: ReadonlyArray<EventKind> = [kind(FAILED, MR), kind(RUN_FAILED)]

const input = (name: string, more: Partial<InputSpec> = {}): InputSpec => ({
  name,
  type: "string",
  label: literal(name),
  ...more,
})

const launchable = (
  name: string,
  bindings: Launchable["bindings"],
  inputs: ReadonlyArray<InputSpec> = [],
): Launchable => ({
  subject: { kind: "agent", name },
  digest: name,
  label: literal(name),
  description: literal(name),
  inputs,
  outputs: [],
  bindings,
  placement: { _tag: "Here" },
  effects: "read",
  issues: [],
})

const fixCi = launchable(
  "fix-ci",
  [{ kind: MR, inputs: { branch: { from: "target", field: "branch" } } }],
  [input("branch"), input("tone", { type: { choice: ["calm", "short"] }, default: "short" })],
)
const onWorkspace = launchable("tidy", [])
const anywhere = launchable("ask", [{ kind: "*" }])

const rule = (more: Partial<Rule> = {}): Rule => ({
  id: "fix-ci",
  name: "Fix CI",
  enabled: true,
  on: [FAILED],
  where: { mine: true },
  whereOn: { [FAILED]: { pipeline: "failed" } },
  subject: fixCi.subject,
  inputs: {},
  owner: "core",
  since: 1,
  createdAt: 1,
  updatedAt: 1,
  allowed: null,
  ...more,
})

describe("the editor of an automation", () => {
  it("shows every section in one step, and only one", () => {
    const shown = STEP_IDS.flatMap((step): ReadonlyArray<string> => STEPS[step])
    expect(shown.toSorted()).toEqual([...SECTIONS].toSorted())
    for (const section of SECTIONS) expect(STEPS[stepOf(section)]).toContain(section)
  })

  it("starts a new one enabled, as a dry run, with nothing picked", () => {
    expect(newEditing()).toMatchObject({
      enabled: true,
      start: "shadow",
      subject: null,
      events: [],
    })
  })

  it("keeps the inputs a rule takes from its event, and saves none when there is none", () => {
    const editing = editingOf(rule({ inputsFrom: { tone: "pipeline" } }))
    expect(editing.inputsFrom).toEqual({ tone: "pipeline" })
    expect(specOf("fix-ci", editing, fixCi.subject).inputsFrom).toEqual({ tone: "pipeline" })
    const none = specOf("fix-ci", { ...editing, inputsFrom: {} }, fixCi.subject)
    expect("inputsFrom" in none).toBe(false)
  })

  it("starts from an event by its address", () => {
    expect(newRuleRouteOn("custom.build_finished")).toBe(
      "/automations/new?on=custom.build_finished",
    )
  })

  it("joins a rule's conditions on every event to each event's own, and saves them per event", () => {
    const editing = editingOf(rule())
    expect(editing.events).toEqual([{ name: FAILED, where: { mine: true, pipeline: "failed" } }])
    const spec = specOf("fix-ci", { ...editing, name: "  Fix CI " }, fixCi.subject)
    expect(spec).toEqual({
      id: "fix-ci",
      name: "Fix CI",
      enabled: true,
      on: [FAILED],
      where: {},
      whereOn: { [FAILED]: { mine: true, pipeline: "failed" } },
      subject: fixCi.subject,
      inputs: {},
    })
  })

  it("leaves out conditions and a workspace it does not have", () => {
    const editing: Editing = {
      ...newEditing(),
      name: "a",
      events: [{ name: RUN_FAILED, where: {} }],
    }
    const spec = specOf("a", editing, onWorkspace.subject)
    expect("whereOn" in spec).toBe(false)
    expect("workspace" in spec).toBe(false)
    expect(specOf("a", { ...editing, workspace: "api" }, onWorkspace.subject).workspace).toBe("api")
  })

  it("gives a saved rule back as what SaveRule takes, without my yes nor where it stands", () => {
    const { owner: _o, since: _s, createdAt: _c, updatedAt: _u, allowed: _a, ...spec } = rule()
    expect(specOfRule(rule())).toEqual(spec)
    const view = {
      ...rule({ allowed: { at: 1, saw: null } }),
      standing: "alone",
      sight: null,
      held: 3,
    }
    expect(specOfRule(view as RuleView)).toEqual(spec)
    expect(specOfRule(rule({ shadow: { since: 1, seenAt: 1 } }))).toEqual(spec)
  })

  it("keeps how a rule gathers and its own cap, and saves them for events only", () => {
    const gather = { quietMs: 45_000, atMostMs: 300_000 }
    const editing = editingOf(rule({ gather, perDay: 40 }))
    expect(editing).toMatchObject({ gathers: true, gather, perDay: "40" })
    const spec = specOf("fix-ci", editing, fixCi.subject)
    expect(spec).toMatchObject({ gather, perDay: 40 })
    // What I see when I let it start alone says both.
    expect(aloneSightOf(spec, fixCi)).toMatchObject({ gather, perDay: 40 })
    expect(replaySpecOf(editing, "fix-ci")).toEqual(spec)
    // Off, or empty: neither is saved, and what it waited is kept to switch back.
    const off = specOf("fix-ci", { ...editing, gathers: false, perDay: " " }, fixCi.subject)
    expect(off).not.toHaveProperty("gather")
    expect(off).not.toHaveProperty("perDay")
    // At a time, there is nothing to gather.
    const timed = specOf("fix-ci", { ...editing, trigger: "schedule" }, fixCi.subject)
    expect(timed).not.toHaveProperty("gather")
    expect(timed).not.toHaveProperty("perDay")
    const plain = editingOf(rule())
    expect(plain).toMatchObject({ gathers: false, perDay: "" })
    expect(specOf("fix-ci", plain, fixCi.subject)).not.toHaveProperty("gather")
  })

  it("offers waits within bounds, the one it has among them, the longest never under the quiet", () => {
    const waits = waitsOf(60_000)
    expect([waits[0], waits.at(-1)]).toEqual([10_000, 3_600_000])
    expect(waitsOf(45_000)).toContain(45_000)
    expect(waitsOf(300_000, 120_000)[0]).toBe(120_000)
    const gather = { quietMs: 60_000, atMostMs: 300_000 }
    expect(withQuiet(gather, 120_000)).toEqual({ quietMs: 120_000, atMostMs: 300_000 })
    expect(withQuiet(gather, 600_000)).toEqual({ quietMs: 600_000, atMostMs: 600_000 })
  })

  it("starts alone only when the rule does now, else asks me first", () => {
    const allowed = rule({ allowed: { at: 1, saw: null } })
    expect(editingOf({ ...allowed, standing: "alone" }).start).toBe("alone")
    expect(editingOf({ ...allowed, standing: "changed" }).start).toBe("ask")
    expect(editingOf({ ...allowed, standing: "unknown" }).start).toBe("ask")
    // As `SaveRule` gives it back: by my yes.
    expect(editingOf(allowed).start).toBe("alone")
    expect(editingOf(rule()).start).toBe("ask")
    // A dry run stays one.
    const shadow = rule({ shadow: { since: 1, seenAt: 1 } })
    expect(editingOf({ ...shadow, standing: "shadow" }).start).toBe("shadow")
    expect(editingOf(shadow).start).toBe("shadow")
  })

  it("saves a new dry run by its start, keeps one, and turns a live rule into one after", () => {
    const editing: Editing = { ...editingOf(rule()), start: "shadow" }
    const spec = specOf("fix-ci", editing, fixCi.subject)
    expect(saveStartOf(editing, spec, fixCi, null)).toEqual({
      spec: { ...spec, start: "shadow" },
      dryRunAfter: false,
    })
    expect(saveStartOf(editing, spec, fixCi, "shadow")).toEqual({ spec, dryRunAfter: false })
    expect(saveStartOf(editing, spec, fixCi, "alone")).toEqual({ spec, dryRunAfter: true })
    // Asking first, new: it is born asking; a dry run I set to ask goes live so.
    const asking: Editing = { ...editing, start: "ask" }
    expect(saveStartOf(asking, spec, fixCi, null)).toEqual({
      spec: { ...spec, start: "ask" },
      alone: null,
      dryRunAfter: false,
    })
    expect(saveStartOf(asking, spec, fixCi, "shadow")).toEqual({
      spec,
      alone: null,
      dryRunAfter: false,
    })
    expect(saveStartOf({ ...editing, start: "alone" }, spec, undefined, "shadow")).toBeUndefined()
  })

  it("sends what I see when it starts alone, nothing to see when its action is unknown", () => {
    const editing = { ...editingOf(rule()), start: "alone" as const }
    const spec = specOf("fix-ci", editing, fixCi.subject)
    const sight = aloneSightOf(spec, fixCi)
    expect(sight).not.toBeNull()
    expect(startOf(editing, spec, fixCi)).toEqual({ seen: seenOf(sight as AloneSight) })
    expect(startOf(editing, spec, undefined)).toBeUndefined()
    expect(startOf({ ...editing, start: "ask" }, spec, undefined)).toBeNull()
  })

  it("tells a change from what it started with", () => {
    const start = editingOf(rule())
    expect(isDirty(start, start)).toBe(false)
    expect(isDirty({ ...start, start: "alone" }, start)).toBe(true)
  })

  it("makes a new id of the name, never one taken nor the editor's route", () => {
    expect(newRuleId("Fix the pipeline!", [])).toBe("fix-the-pipeline")
    expect(newRuleId("Résumé review", [])).toBe("resume-review")
    expect(newRuleId("Fix", ["fix"])).toBe("fix-2")
    expect(newRuleId("Fix", ["fix", "fix-2"])).toBe("fix-3")
    expect(newRuleId("New", [])).toBe(`${NEW_RULE_ID}-2`)
    expect(newRuleId("   ", [])).toBe("automation")
    expect(newRuleId("a".repeat(80), []).length).toBeLessThanOrEqual(64)
  })

  it("keeps the conditions of the events kept, and drops those of the events dropped", () => {
    const editing = withEventWhere(withEventNames(newEditing(), [FAILED, RUN_FAILED]), FAILED, {
      pipeline: "failed",
    })
    expect(withEventNames(editing, [FAILED]).events).toEqual([
      { name: FAILED, where: { pipeline: "failed" } },
    ])
    expect(withEventNames(editing, [RUN_FAILED]).events).toEqual([{ name: RUN_FAILED, where: {} }])
  })
})

describe("what it launches", () => {
  it("knows what its events happen to, and when one happens to nothing", () => {
    const events = [
      { name: FAILED, where: {} },
      { name: RUN_FAILED, where: {} },
      { name: "gone.event", where: {} },
    ]
    const entities = entityKindsOf(events, kinds)
    expect(entities).toEqual([MR, null])
    expect(watchesUntargeted(entities)).toBe(true)
    expect(watchesUntargeted([MR])).toBe(false)
  })

  it("offers the actions that plug onto every event's target, a workspace for none", () => {
    const all = [fixCi, onWorkspace, anywhere]
    expect(offeredLaunchables(all, []).map((one) => one.subject.name)).toEqual([
      "fix-ci",
      "tidy",
      "ask",
    ])
    expect(offeredLaunchables(all, [MR]).map((one) => one.subject.name)).toEqual(["fix-ci", "ask"])
    expect(offeredLaunchables(all, [null]).map((one) => one.subject.name)).toEqual(["tidy", "ask"])
    expect(offeredLaunchables(all, [MR, null]).map((one) => one.subject.name)).toEqual(["ask"])
  })

  it("drops the fixed inputs the action picked does not take", () => {
    const editing = withInput(withInput(newEditing(), "tone", "calm"), "other", 1)
    expect(withSubject(editing, fixCi.subject, fixCi).inputs).toEqual({ tone: "calm" })
    expect(withSubject(editing, fixCi.subject, undefined).inputs).toEqual({})
  })

  it("fixes an input of a scalar type, starting from its default", () => {
    const tone = fixCi.inputs[1] as InputSpec
    const control = fixedControlOf(tone)
    expect(control).toEqual({ _tag: "Choice", choices: ["calm", "short"] })
    expect(control === null ? null : startValueOf(tone, control)).toBe("short")
    expect(fixedControlOf(input("notes", { type: "markdown" }))).toEqual({
      _tag: "Text",
      multiline: true,
    })
    expect(fixedControlOf(input("count", { type: "number" }))).toEqual({ _tag: "Number" })
    expect(fixedControlOf(input("note", { type: { target: "*" } }))).toBeNull()
    expect(withoutInput(withInput(newEditing(), "tone", "calm"), "tone").inputs).toEqual({})
  })

  it("says where an input comes from at a firing", () => {
    const [branch, tone] = fixCi.inputs as [InputSpec, InputSpec]
    expect(inputOriginOf(branch, fixCi, [MR], {})).toBe("target")
    expect(inputOriginOf(branch, fixCi, [MR], { branch: "main" })).toBe("fixed")
    expect(inputOriginOf(tone, fixCi, [MR], {})).toBe("default")
    expect(inputOriginOf(input("other"), fixCi, [MR], {})).toBe("open")
    expect(inputOriginOf(branch, fixCi, [], {})).toBe("open")
  })
})

describe("what it lacks to be saved", () => {
  const context: EditorContext = { kinds, launchables: [fixCi, onWorkspace], workspaces: null }
  const keys = (editing: Editing, given: EditorContext = context) =>
    editorIssues(editing, given).map(
      (issue) => `${issue.section}:${"key" in issue.text ? issue.text.key : ""}`,
    )

  it("asks for a name, an event and an action, section by section", () => {
    expect(keys(newEditing())).toEqual([
      "identity:web.automations.issue.name",
      "events:web.automations.issue.events",
      "action:web.automations.issue.action",
    ])
  })

  it("says an object fixed with a field it needs still empty", () => {
    const person = input("person", { type: { record: { city: "string" }, required: ["city"] } })
    const launchable = { ...onWorkspace, inputs: [person] }
    const wrong = (value: Value) =>
      editorIssues(withInput({ ...newEditing(), subject: launchable.subject }, "person", value), {
        ...context,
        launchables: [launchable],
      }).filter((one) => "key" in one.text && one.text.key.endsWith("inputWrong")).length
    expect(wrong({})).toBe(1)
    expect(wrong({ city: "Paris" })).toBe(0)
  })

  it("says a condition or an input that reads a field its event no longer has", () => {
    const editing: Editing = {
      ...newEditing(),
      name: "A",
      events: [{ name: FAILED, where: { gone: true } }],
      subject: fixCi.subject,
      inputsFrom: { branch: "gone" },
    }
    expect(keys(editing)).toEqual([
      "events:web.automations.issue.conditionGone",
      "action:web.automations.issue.inputFromGone",
    ])
  })

  it("says an unknown event, a condition with no value, an action gone or not offered", () => {
    const editing: Editing = {
      ...newEditing(),
      name: "A",
      events: [
        { name: FAILED, where: { pipeline: " " } },
        { name: "gone.event", where: {} },
      ],
      subject: onWorkspace.subject,
    }
    expect(keys(editing)).toEqual([
      "events:web.automations.issue.unknownEvent",
      "events:web.automations.issue.emptyValue",
      "action:web.automations.issue.actionNotOffered",
    ])
    expect(keys({ ...editing, events: [], subject: { kind: "agent", name: "gone" } })).toEqual([
      "events:web.automations.issue.events",
      "action:web.automations.issue.actionGone",
    ])
  })

  it("wants a cap of a day that is a whole number in its bounds, or none", () => {
    const editing = editingOf(rule())
    const wrong = ["pace:web.automations.issue.perDay"]
    for (const perDay of ["0", "101", "ten", "1.5"]) {
      expect(keys({ ...editing, perDay })).toEqual(wrong)
    }
    for (const perDay of ["", " ", "1", "100"]) expect(keys({ ...editing, perDay })).toEqual([])
    // A time has none: what was typed for events does not hold it back.
    const timed = { trigger: "schedule", workspace: "api", subject: onWorkspace.subject } as const
    expect(keys({ ...editing, ...timed, perDay: "0" })).toEqual([])
  })

  it("says nothing that depends on what is still read", () => {
    const editing: Editing = {
      ...newEditing(),
      name: "A",
      events: [{ name: "gone.event", where: {} }],
      subject: { kind: "agent", name: "gone" },
    }
    expect(keys(editing, { kinds: null, launchables: null, workspaces: null })).toEqual([])
  })
})

describe("an automation that starts at a time", () => {
  const NOW = Date.parse("2026-12-18T14:20:00Z")
  const context: EditorContext = {
    kinds,
    launchables: [fixCi, onWorkspace],
    workspaces: null,
    clock: { zone: "UTC", now: NOW },
  }
  const scheduled: Editing = {
    ...newEditing(),
    name: "Daily review",
    trigger: "schedule",
    events: [{ name: FAILED, where: { pipeline: "failed" } }],
    subject: onWorkspace.subject,
    workspace: "api",
  }

  it("refuses a workspace its action does not work in", () => {
    const workspaces = ["api", "web"].map(
      (id) => ({ id, name: id, remote: null }) as unknown as Workspace,
    )
    const onlyWeb = { ...onWorkspace, workspaces: [{ repo: null, name: "web" }] }
    const at = (workspace: string) =>
      editorIssues({ ...scheduled, workspace }, { ...context, launchables: [onlyWeb], workspaces })
    expect(at("web")).toEqual([])
    expect(at("api").map((one) => one.section)).toEqual(["where"])
  })

  it("is saved with its moment and no event, and read back as it was", () => {
    const spec = specOf("daily", scheduled, onWorkspace.subject)
    expect(spec).toMatchObject({ on: [], where: {}, workspace: "api", schedule: NEW_SCHEDULE })
    expect(spec).not.toHaveProperty("whereOn")
    const rule: Rule = {
      ...spec,
      owner: "core",
      since: 0,
      createdAt: 0,
      updatedAt: 0,
      allowed: null,
    }
    const back = editingOf(rule)
    expect([back.trigger, back.schedule, back.workspace]).toEqual(["schedule", NEW_SCHEDULE, "api"])
    // Back to events: its moment waits, as it was.
    expect(
      specOf("daily", { ...scheduled, trigger: "event" }, fixCi.subject).schedule,
    ).toBeUndefined()
  })

  it("runs in a workspace, whatever its events", () => {
    expect(entitiesOf(scheduled, kinds)).toEqual([null])
    expect(entitiesOf({ ...scheduled, trigger: "event" }, kinds)).toEqual([MR])
  })

  it("asks for no workspace when its action works in none", () => {
    const anywhere: Launchable = {
      ...onWorkspace,
      bindings: [],
      placement: { _tag: "NoWorkspace" },
    }
    const nowhere = { ...scheduled, workspace: null }
    expect(worksNowhere(nowhere, [anywhere])).toBe(true)
    expect(worksNowhere(nowhere, [onWorkspace])).toBe(false)
    expect(worksNowhere(nowhere, null)).toBe(false)
    expect(editorIssues(nowhere, { ...context, launchables: [anywhere] })).toEqual([])
  })

  it("needs a workspace and a moment that happens, never an event", () => {
    const keys = (editing: Editing) =>
      editorIssues(editing, context).map(
        (issue) => `${issue.section}:${"key" in issue.text ? issue.text.key : ""}`,
      )
    expect(keys(scheduled)).toEqual([])
    expect(keys({ ...scheduled, workspace: null })).toEqual([
      "where:web.automations.issue.scheduleWorkspace",
    ])
    expect(
      keys({ ...scheduled, schedule: { ...NEW_SCHEDULE, when: { _tag: "Once", at: NOW - 1 } } }),
    ).toEqual(["events:core.clock.issue.past"])
    // An action that does not run in a workspace is not offered.
    expect(keys({ ...scheduled, subject: fixCi.subject })).toEqual([
      "action:web.automations.issue.actionNotOffered",
    ])
  })
})

describe("replaySpecOf", () => {
  it("replays the events I picked and their conditions, with or without an action or an id", () => {
    const editing: Editing = {
      ...newEditing(),
      events: [{ name: "forge.pushed", where: { branch: "main" } }],
    }
    const spec = replaySpecOf(editing, null)
    expect(spec?.on).toEqual(["forge.pushed"])
    expect(spec?.whereOn).toEqual({ "forge.pushed": { branch: "main" } })
    expect(replaySpecOf(editing, "mine")?.id).toBe("mine")
    expect(replaySpecOf(editing, NEW_RULE_ID)?.id).toBe(NEW_RULE_ID)
  })

  it("has nothing to replay before an event is picked, or at a time", () => {
    expect(replaySpecOf(newEditing(), null)).toBeNull()
    const atATime: Editing = {
      ...newEditing(),
      trigger: "schedule",
      events: [{ name: "forge.pushed", where: {} }],
    }
    expect(replaySpecOf(atATime, null)).toBeNull()
  })
})
