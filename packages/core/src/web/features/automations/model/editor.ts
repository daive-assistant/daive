// What the editor of an automation holds and checks: its name, its events and their conditions,
// the action it launches with its fixed inputs, where it runs at an event on no target, and how it
// starts. Every function here is pure: the catalog and the kinds of event come in.

import {
  aloneSightOf,
  bindingFor,
  DEFAULT_LATE,
  type EventKind,
  effectiveBindings,
  type InputSpec,
  isTextType,
  type Launchable,
  type OnSchedule,
  RULE_ID_PATTERN,
  type Rule,
  type RuleMode,
  type RuleScalar,
  type RuleSpec,
  type RuleStanding,
  type RuleView,
  type Subject,
  seenOf,
  subjectKey,
  type Text,
  targetFills,
  type Value,
  WORKSPACE_KIND,
  whenIssue,
} from "@daive/sdk/contracts"
import { AutomationsWebMessages } from "../messages.ts"

/** One event the automation fires on, with the conditions its data must hold. */
export interface WatchedEvent {
  readonly name: string
  readonly where: Readonly<Record<string, RuleScalar>>
}

/** How an automation starts: when an event happens, or at a time. */
export type RuleTrigger = "event" | "schedule"

/** The moment a new automation that starts at a time starts with: weekdays at 09:00. */
export const NEW_SCHEDULE: OnSchedule = {
  when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["09:00"] },
  late: DEFAULT_LATE,
}

/** What the editor holds: a rule of mine, as I write it. */
export interface Editing {
  readonly name: string
  readonly enabled: boolean
  /** When an event happens (its `events`), or at a time (its `schedule`). */
  readonly trigger: RuleTrigger
  readonly events: ReadonlyArray<WatchedEvent>
  /** Its moment, kept while I look at events: switching back finds it as it was. */
  readonly schedule: OnSchedule
  /** What it launches; `null` until I pick it. */
  readonly subject: Subject | null
  /** The inputs I fixed, by name; the others come from the target and the defaults. */
  readonly inputs: Readonly<Record<string, Value>>
  /**
   * How it starts, as I choose it: saved with it, out of what is saved of it (`SaveRule.alone`,
   * `RuleSpec.start`, `DryRunRule`). Alone, my yes holds for what I save: what the editor shows.
   * A dry run, it starts by itself and holds its writes until I let it go live.
   */
  readonly start: RuleMode
  /** Where it runs at an event on no target, outside a run; `null`: it waits for me then. */
  readonly workspace: string | null
}

/** The route of the editor of a new automation; `NEW_RULE_ID` is never given to a rule. */
export const NEW_RULE_ID = "new"

/** The editor of a new automation: the palette's "New automation". */
export const NEW_RULE_ROUTE = `/automations/${NEW_RULE_ID}`

/** A new automation: enabled, a dry run (`DryRunsTab` until I let it go live), nothing picked yet. */
export const newEditing = (): Editing => ({
  name: "",
  enabled: true,
  trigger: "event",
  events: [],
  schedule: NEW_SCHEDULE,
  subject: null,
  inputs: {},
  start: "shadow",
  workspace: null,
})

/**
 * A saved rule as the editor holds it. The conditions on every event (`where`) join those of each
 * event (`whereOn`): the rule holds an event to both, so the meaning is kept. It starts alone only
 * when it does now (`standing`, when known; my yes otherwise, as `SaveRule` gives it back): changed
 * since my yes, or its action unknown, it asks me first until I say. A dry run stays one.
 */
export const editingOf = (rule: Rule & Partial<Pick<RuleView, "standing">>): Editing => ({
  name: rule.name,
  enabled: rule.enabled,
  trigger: rule.schedule === undefined ? "event" : "schedule",
  schedule: rule.schedule ?? NEW_SCHEDULE,
  events: rule.on.map((name) => ({ name, where: { ...rule.where, ...rule.whereOn?.[name] } })),
  subject: rule.subject,
  inputs: rule.inputs,
  start: startNowOf(rule),
  workspace: rule.workspace ?? null,
})

/**
 * What `SaveRule` takes, once a subject is picked: each event's conditions in `whereOn` (only
 * those that have some), its name trimmed, its workspace only when one is picked. At a time, its
 * moment and no event.
 */
export const specOf = (id: string, editing: Editing, subject: Subject): RuleSpec => {
  if (editing.trigger === "schedule") {
    return {
      id,
      name: editing.name.trim(),
      enabled: editing.enabled,
      on: [],
      where: {},
      subject,
      inputs: editing.inputs,
      ...(editing.workspace === null ? {} : { workspace: editing.workspace }),
      schedule: editing.schedule,
    }
  }
  const whereOn = Object.fromEntries(
    editing.events
      .filter((event) => Object.keys(event.where).length > 0)
      .map((event) => [event.name, event.where]),
  )
  return {
    id,
    name: editing.name.trim(),
    enabled: editing.enabled,
    on: editing.events.map((event) => event.name),
    where: {},
    ...(Object.keys(whereOn).length === 0 ? {} : { whereOn }),
    subject,
    inputs: editing.inputs,
    ...(editing.workspace === null ? {} : { workspace: editing.workspace }),
  }
}

/** The id a rule's replay is asked with while it has none of its own: any id would do. */
const REPLAY_ID = "replay"

/**
 * What "Last 7 days" replays of the rule as I write it (`ListBacktest`): its events and their
 * conditions, its action if picked (the replay does not read it). `null` when there is nothing to
 * replay: no event picked yet, or it starts at a time.
 */
export const replaySpecOf = (editing: Editing, id: string | null): RuleSpec | null => {
  if (editing.trigger === "schedule" || editing.events.length === 0) return null
  const named = id !== null && RULE_ID_PATTERN.test(id) ? id : REPLAY_ID
  return specOf(named, editing, editing.subject ?? { kind: "", name: "" })
}

/** A rule's fields that `SaveRule` takes again: what is saved of it, as it is. */
export const specOfRule = (rule: Rule | RuleView): RuleSpec => {
  const {
    owner: _owner,
    since: _since,
    createdAt: _created,
    updatedAt: _updated,
    allowed: _allowed,
    shadow: _shadow,
    ...rest
  } = rule
  const {
    standing: _standing,
    sight: _sight,
    ...spec
  } = rest as typeof rest & Partial<Pick<RuleView, "standing" | "sight">>
  return spec
}

/** How a saved rule starts now, as the editor chooses it. */
const startNowOf = (rule: Rule & Partial<Pick<RuleView, "standing">>): RuleMode => {
  const standing =
    rule.standing ??
    ((rule.shadow ?? null) !== null ? "shadow" : rule.allowed === null ? "ask" : "alone")
  return standing === "alone" || standing === "shadow" ? standing : "ask"
}

/**
 * How what the editor holds is saved, as `spec`: what `SaveRule` takes (`alone`, absent when how
 * it starts is kept, or, new, `start` says it: `RuleSpec.start`), and whether it is made a dry run
 * again once saved (`DryRunRule`), a live rule I turned to one. `before`: where the rule stands,
 * `null` for a new one. `undefined` when it would start alone but its action is not known.
 */
export const saveStartOf = (
  editing: Editing,
  spec: RuleSpec,
  launchable: Launchable | undefined,
  before: RuleStanding | null,
):
  | {
      readonly spec: RuleSpec
      readonly alone?: { readonly seen: string } | null
      readonly dryRunAfter: boolean
    }
  | undefined => {
  const created =
    before === null
      ? ({ ...spec, start: editing.start === "shadow" ? "shadow" : "ask" } as const)
      : spec
  if (editing.start === "shadow") {
    return { spec: created, dryRunAfter: before !== null && before !== "shadow" }
  }
  const alone = startOf(editing, spec, launchable)
  return alone === undefined ? undefined : { spec: created, alone, dryRunAfter: false }
}

/**
 * How `SaveRule` starts what the editor holds, saved as `spec`: alone on what I see of it now
 * (`launchable`, its action), or asking first. `undefined` when it would start alone but its
 * action is not known: there is nothing I could have seen.
 */
export const startOf = (
  editing: Editing,
  spec: RuleSpec,
  launchable: Launchable | undefined,
): { readonly seen: string } | null | undefined => {
  if (editing.start !== "alone") return null
  const sight = aloneSightOf(spec, launchable ?? null)
  return sight === null ? undefined : { seen: seenOf(sight) }
}

/** Whether the editor holds something other than `start`: leaving it then asks first. */
export const isDirty = (editing: Editing, start: Editing): boolean =>
  JSON.stringify(editing) !== JSON.stringify(start)

const MAX_SLUG = 48

/**
 * The id of a new rule, from its name: lower case words joined by dashes (`fix-the-pipeline`),
 * `automation` without any, never one of `taken` nor `NEW_RULE_ID` (a number added). Pure.
 */
export const newRuleId = (name: string, taken: ReadonlyArray<string>): string => {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/, "")
  const base = slug === "" ? "automation" : slug
  const used = new Set([...taken, NEW_RULE_ID])
  if (!used.has(base) && RULE_ID_PATTERN.test(base)) return base
  for (let n = 2; ; n++) {
    const next = `${base}-${n}`
    if (!used.has(next)) return next
  }
}

// ——— Events and conditions ———

/**
 * The events ticked in the picker, by name: those kept keep their conditions, the new ones come
 * with none, those dropped lose theirs. Pure.
 */
export const withEventNames = (editing: Editing, names: ReadonlyArray<string>): Editing => ({
  ...editing,
  events: names.map(
    (name) => editing.events.find((event) => event.name === name) ?? { name, where: {} },
  ),
})

/** The event `name` dropped, with its conditions. Pure. */
export const withoutEvent = (editing: Editing, name: string): Editing => ({
  ...editing,
  events: editing.events.filter((event) => event.name !== name),
})

/** The conditions of the event `name` replaced by `where`. Pure. */
export const withEventWhere = (
  editing: Editing,
  name: string,
  where: Readonly<Record<string, RuleScalar>>,
): Editing => ({
  ...editing,
  events: editing.events.map((event) => (event.name === name ? { ...event, where } : event)),
})

/** How many conditions its events hold, together. Pure. */
export const conditionCount = (events: ReadonlyArray<WatchedEvent>): number =>
  events.reduce((count, event) => count + Object.keys(event.where).length, 0)

/**
 * The kinds of entity its events happen to, each once, in their order: a kind's full name, or
 * `null` for an event on no entity. Events Daive does not know count for nothing. Pure.
 */
export const entityKindsOf = (
  events: ReadonlyArray<WatchedEvent>,
  kinds: ReadonlyArray<EventKind>,
): ReadonlyArray<string | null> => {
  const found: Array<string | null> = []
  for (const event of events) {
    const kind = kinds.find((one) => one.name === event.name)
    if (kind === undefined) continue
    const entity = kind.entity ?? null
    if (!found.includes(entity)) found.push(entity)
  }
  return found
}

/**
 * The kinds of entity a launch of what the editor holds is on: its events' (`entityKindsOf`), or
 * none at a time (it runs in a workspace). Pure.
 */
export const entitiesOf = (
  editing: Editing,
  kinds: ReadonlyArray<EventKind>,
): ReadonlyArray<string | null> =>
  editing.trigger === "schedule" ? [null] : entityKindsOf(editing.events, kinds)

/** Whether one of its events happens to no entity: it then runs in a workspace. Pure. */
export const watchesUntargeted = (entities: ReadonlyArray<string | null>): boolean =>
  entities.includes(null)

// ——— The action ———

/** The kind of target a launch of the rule is on, for an event on `entity` (none: a workspace). */
const targetKindOf = (entity: string | null): string => entity ?? WORKSPACE_KIND

/** Whether `launchable` plugs onto the target of an event on `entity` (none: a workspace). */
const plugsOnto = (launchable: Launchable, entity: string | null): boolean => {
  const kind = targetKindOf(entity)
  return effectiveBindings(launchable.bindings).some(
    (binding) => binding.kind === kind || binding.kind === "*",
  )
}

/**
 * The actions it may launch: those that plug onto the target of each of its events (the event's
 * entity, or a workspace for an event on none). Every action while no event is picked. Pure.
 */
export const offeredLaunchables = (
  launchables: ReadonlyArray<Launchable>,
  entities: ReadonlyArray<string | null>,
): ReadonlyArray<Launchable> =>
  launchables.filter((launchable) => entities.every((entity) => plugsOnto(launchable, entity)))

/** The action `subject` names in the catalog, if it is there. Pure. */
export const launchableOf = (
  launchables: ReadonlyArray<Launchable>,
  subject: Subject,
): Launchable | undefined => {
  const key = subjectKey(subject)
  return launchables.find((one) => subjectKey(one.subject) === key)
}

/** The action picked: its fixed inputs that it no longer declares dropped. Pure. */
export const withSubject = (
  editing: Editing,
  subject: Subject,
  launchable: Launchable | undefined,
): Editing => ({
  ...editing,
  subject,
  inputs:
    launchable === undefined
      ? {}
      : Object.fromEntries(
          Object.entries(editing.inputs).filter(([name]) =>
            launchable.inputs.some((input) => input.name === name),
          ),
        ),
})

// ——— Inputs ———

/** A value an input can be fixed to here: a text, a number, yes or no, a choice. */
export type FixedControl =
  | { readonly _tag: "Text"; readonly multiline: boolean }
  | { readonly _tag: "Number" }
  | { readonly _tag: "Boolean" }
  | { readonly _tag: "Choice"; readonly choices: ReadonlyArray<string> }

/** The control that fixes `input`, or `null` for one only a launch can fill (a list, a file). */
export const fixedControlOf = (input: InputSpec): FixedControl | null => {
  const type = input.type
  if (isTextType(type)) {
    return {
      _tag: "Text",
      multiline: input.multiline === true || type === "text" || type === "markdown",
    }
  }
  if (type === "date") return { _tag: "Text", multiline: false }
  if (type === "number") return { _tag: "Number" }
  if (type === "boolean") return { _tag: "Boolean" }
  if (typeof type === "object" && "choice" in type) return { _tag: "Choice", choices: type.choice }
  return null
}

/** The value an input starts with once I fix it: its default when it fits, else an empty one. */
export const startValueOf = (input: InputSpec, control: FixedControl): Value => {
  const fallback = input.default
  switch (control._tag) {
    case "Text":
      return typeof fallback === "string" ? fallback : ""
    case "Number":
      return typeof fallback === "number" ? fallback : 0
    case "Boolean":
      return typeof fallback === "boolean" ? fallback : true
    case "Choice":
      return typeof fallback === "string" && control.choices.includes(fallback)
        ? fallback
        : (control.choices[0] ?? "")
  }
}

/** The input `name` fixed to `value`. Pure. */
export const withInput = (editing: Editing, name: string, value: Value): Editing => ({
  ...editing,
  inputs: { ...editing.inputs, [name]: value },
})

/** The input `name` no longer fixed: it comes from the target or its default again. Pure. */
export const withoutInput = (editing: Editing, name: string): Editing => ({
  ...editing,
  inputs: Object.fromEntries(Object.entries(editing.inputs).filter(([one]) => one !== name)),
})

/**
 * Where an input's value comes from at a firing, when I do not fix it: the target (the action's
 * binding names a source for it, or it takes the target itself), its default, or nothing it
 * declares (the launch then fills it as the dialog would, or the firing waits for me).
 */
export type InputOrigin = "fixed" | "target" | "default" | "open"

/** Where `input` takes its value at a firing of a rule whose events happen to `entities`. Pure. */
export const inputOriginOf = (
  input: InputSpec,
  launchable: Launchable,
  entities: ReadonlyArray<string | null>,
  inputs: Readonly<Record<string, Value>>,
): InputOrigin => {
  if (input.name in inputs) return "fixed"
  const fromTarget =
    entities.length > 0 &&
    entities.every((entity) => {
      const kind = targetKindOf(entity)
      const binding = bindingFor(launchable, kind)
      return binding?.inputs?.[input.name] !== undefined || targetFills(kind, input)
    })
  if (fromTarget) return "target"
  return input.default === undefined ? "open" : "default"
}

// ——— Issues ———

/** The sections of the editor, in their order. */
export const SECTIONS = ["identity", "events", "action", "where", "mode"] as const
export type SectionId = (typeof SECTIONS)[number]

/** The anchor of a section, for its outline. */
export const sectionAnchor = (section: SectionId) => `automation-${section}`

/** An issue of the editor, and the section it shows in. */
export interface EditorIssue {
  readonly section: SectionId
  readonly text: Text
}

/** What the editor's issues are checked against; a part `null` while it is read. */
export interface EditorContext {
  readonly kinds: ReadonlyArray<EventKind> | null
  readonly launchables: ReadonlyArray<Launchable> | null
  /** The zone and the moment a time is checked in (the browser's); unchecked without them. */
  readonly clock?: { readonly zone: string; readonly now: number } | undefined
}

const issue = (section: SectionId, text: Text): EditorIssue => ({ section, text })

/**
 * What the editor holds lacks to be saved, section by section, in their order: a name, an event,
 * every event known to Daive, every condition with a value, an action that exists and plugs onto
 * its events' targets. Nothing that depends on what is still read. Pure.
 */
export const editorIssues = (
  editing: Editing,
  context: EditorContext,
): ReadonlyArray<EditorIssue> => {
  const text = AutomationsWebMessages.text
  const found: Array<EditorIssue> = []
  if (editing.name.trim() === "") found.push(issue("identity", text("issue.name")))
  const kinds = context.kinds
  if (editing.trigger === "schedule") {
    const clock = context.clock
    const wrong =
      clock === undefined ? null : whenIssue(editing.schedule.when, clock.zone, clock.now)
    if (wrong !== null) found.push(issue("events", wrong))
    if (editing.workspace === null) found.push(issue("where", text("issue.scheduleWorkspace")))
  } else {
    if (editing.events.length === 0) found.push(issue("events", text("issue.events")))
    if (
      kinds !== null &&
      editing.events.some((event) => !kinds.some((k) => k.name === event.name))
    ) {
      found.push(issue("events", text("issue.unknownEvent")))
    }
    for (const event of editing.events) {
      for (const [field, value] of Object.entries(event.where)) {
        if (typeof value === "string" && value.trim() === "") {
          found.push(issue("events", text("issue.emptyValue", { field })))
        }
      }
    }
  }
  const subject = editing.subject
  if (subject === null) found.push(issue("action", text("issue.action")))
  else if (context.launchables !== null) {
    const launchable = launchableOf(context.launchables, subject)
    if (launchable === undefined) found.push(issue("action", text("issue.actionGone")))
    else if (kinds !== null) {
      const entities = entitiesOf(editing, kinds)
      if (offeredLaunchables([launchable], entities).length === 0) {
        found.push(issue("action", text("issue.actionNotOffered")))
      }
    }
  }
  return found.toSorted((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section))
}

/** The issues of one section. Pure. */
export const issuesIn = (
  issues: ReadonlyArray<EditorIssue>,
  section: SectionId,
): ReadonlyArray<Text> => issues.filter((one) => one.section === section).map((one) => one.text)
