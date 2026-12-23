// What the editor of an automation holds and checks: its name, its events and their conditions,
// the action it launches with its fixed inputs, where it runs at an event on no target, and how it
// starts. Every function here is pure: the catalog and the kinds of event come in.

import {
  AUTOMATIONS_PER_RULE_DAY,
  aloneSightOf,
  DEFAULT_LATE,
  type EventKind,
  GATHER_MS,
  type Gather,
  isLiteral,
  isOutsideWorkspaces,
  type Launchable,
  launchableOf,
  lostInputsFrom,
  type OnSchedule,
  offeredLaunchables,
  RULE_ID_PATTERN,
  type Rule,
  type RuleMode,
  type RuleScalar,
  type RuleSpec,
  type RuleStanding,
  type RuleView,
  type Subject,
  seenOf,
  type Text,
  unfitInputs,
  type Value,
  type Workspace,
  whenIssue,
  worksIn,
} from "@daive/sdk/contracts"
import { AutomationsWebMessages } from "../messages.ts"
import { wholeOf } from "./limits.ts"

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

/** How a new automation waits once I ask it to gather its events: a minute of quiet, 5 at most. */
export const NEW_GATHER: Gather = { quietMs: 60_000, atMostMs: 300_000 }

/** What the editor holds: a rule of mine, as I write it. */
export interface Editing {
  readonly name: string
  readonly enabled: boolean
  /** When an event happens (its `events`), or at a time (its `schedule`). */
  readonly trigger: RuleTrigger
  readonly events: ReadonlyArray<WatchedEvent>
  /** Its moment, kept while I look at events: switching back finds it as it was. */
  readonly schedule: OnSchedule
  /** On events: whether it starts once for a burst of them, as `gather` says. */
  readonly gathers: boolean
  /** How long it waits, kept while it does not gather: switching back finds it as it was. */
  readonly gather: Gather
  /** On events: its own cap of a day, as typed; empty: the one of Settings › Automations. */
  readonly perDay: string
  /** What it launches; `null` until I pick it. */
  readonly subject: Subject | null
  /** The inputs I fixed, by name; the others come from the target and the defaults. */
  readonly inputs: Readonly<Record<string, Value>>
  /** The inputs it takes from its event: a field of its data, by input name. */
  readonly inputsFrom: Readonly<Record<string, string>>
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

/** The same, starting on the event `name`. */
export const newRuleRouteOn = (name: string): string =>
  `${NEW_RULE_ROUTE}?on=${encodeURIComponent(name)}`

/** A new automation: enabled, a dry run (`DryRunsTab` until I let it go live), nothing picked yet. */
export const newEditing = (): Editing => ({
  name: "",
  enabled: true,
  trigger: "event",
  events: [],
  schedule: NEW_SCHEDULE,
  gathers: false,
  gather: NEW_GATHER,
  perDay: "",
  subject: null,
  inputs: {},
  inputsFrom: {},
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
  gathers: rule.gather !== undefined,
  gather: rule.gather ?? NEW_GATHER,
  perDay: rule.perDay === undefined ? "" : String(rule.perDay),
  events: rule.on.map((name) => ({ name, where: { ...rule.where, ...rule.whereOn?.[name] } })),
  subject: rule.subject,
  inputs: rule.inputs,
  inputsFrom: rule.inputsFrom ?? {},
  start: startNowOf(rule),
  workspace: rule.workspace ?? null,
})

/**
 * What `SaveRule` takes, once a subject is picked: each event's conditions in `whereOn` (only
 * those that have some), its name trimmed, its workspace only when one is picked, how it
 * gathers only when it does, its own cap when it reads as one. At a time, its moment, and none of
 * what is about events.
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
  const perDay = perDayOf(editing)
  return {
    id,
    name: editing.name.trim(),
    enabled: editing.enabled,
    on: editing.events.map((event) => event.name),
    where: {},
    ...(Object.keys(whereOn).length === 0 ? {} : { whereOn }),
    subject,
    inputs: editing.inputs,
    ...(Object.keys(editing.inputsFrom).length === 0 ? {} : { inputsFrom: editing.inputsFrom }),
    ...(editing.workspace === null ? {} : { workspace: editing.workspace }),
    ...(editing.gathers ? { gather: editing.gather } : {}),
    ...(perDay === null ? {} : { perDay }),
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
    held: _held,
    ...spec
  } = rest as typeof rest & Partial<Pick<RuleView, "standing" | "sight" | "held">>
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

/** The kinds of its events, those Daive knows; none at a time. Pure. */
export const kindsWatched = (
  editing: Editing,
  kinds: ReadonlyArray<EventKind>,
): ReadonlyArray<EventKind> =>
  editing.trigger === "schedule"
    ? []
    : editing.events.flatMap((event) => kinds.find((one) => one.name === event.name) ?? [])

/**
 * The kinds of entity a launch of what the editor holds is on: its events' (`entityKindsOf`), or
 * none at a time (it runs in a workspace, or in none). Pure.
 */
export const entitiesOf = (
  editing: Editing,
  kinds: ReadonlyArray<EventKind>,
): ReadonlyArray<string | null> =>
  editing.trigger === "schedule" ? [null] : entityKindsOf(editing.events, kinds)

/** Whether one of its events happens to no entity: it then runs in a workspace. Pure. */
export const watchesUntargeted = (entities: ReadonlyArray<string | null>): boolean =>
  entities.includes(null)

/** Whether what it launches works in no workspace: nothing to pick then. Pure. */
export const worksNowhere = (
  { subject }: Pick<Editing, "subject">,
  launchables: ReadonlyArray<Launchable> | null,
): boolean => {
  const action = subject === null ? undefined : launchableOf(launchables ?? [], subject)
  return action !== undefined && isOutsideWorkspaces(action)
}

// ——— How often ———

/** The waits the form offers, in ms, within `GATHER_MS`. */
const WAITS_MS = [
  GATHER_MS.min,
  30_000,
  60_000,
  120_000,
  300_000,
  600_000,
  900_000,
  1_800_000,
  GATHER_MS.max,
] as const

/** The waits offered from `min` on, `current` among them even when the form has no such choice. */
export const waitsOf = (current: number, min: number = GATHER_MS.min): ReadonlyArray<number> =>
  [...new Set([...WAITS_MS, current])].filter((ms) => ms >= min).toSorted((a, b) => a - b)

/** `gather` with another quiet: the longest wait follows when it was shorter. Pure. */
export const withQuiet = (gather: Gather, quietMs: number): Gather => ({
  quietMs,
  atMostMs: Math.max(quietMs, gather.atMostMs),
})

/** Its own cap of a day as a number; `null` without one, or while it does not read. */
const perDayOf = (editing: Pick<Editing, "perDay">): number | null =>
  wholeOf(editing.perDay, AUTOMATIONS_PER_RULE_DAY)

// ——— The action ———

// What the action field picks and fixes is shared with the plugins that pick an action
// (`ActionField` of `@daive/sdk/web`); the editor holds it in its own `Editing`, which has its shape.
export {
  type FixedControl,
  fixedControlOf,
  type InputOrigin,
  inputOriginOf,
  launchableOf,
  offeredLaunchables,
  startValueOf,
  withInput,
  withoutInput,
  withSubject,
} from "@daive/sdk/contracts"

// ——— Issues ———

/** The sections of the editor, in their order. */
export const SECTIONS = ["identity", "events", "pace", "action", "where", "mode"] as const
export type SectionId = (typeof SECTIONS)[number]

/** The steps the form shows them in, one at a time, in their order; `review` sums up. */
export const STEPS = {
  when: ["identity", "events", "pace"],
  launch: ["action", "where"],
  start: ["mode"],
  review: [],
} as const satisfies Record<string, ReadonlyArray<SectionId>>
export type StepId = keyof typeof STEPS

export const STEP_IDS = [
  "when",
  "launch",
  "start",
  "review",
] as const satisfies ReadonlyArray<StepId>

/** The step `section` is in. */
export const stepOf = (section: SectionId): StepId =>
  STEP_IDS.find((step) => STEPS[step].some((one) => one === section)) ?? "when"

/** The id of a section's card on the page. */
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
  readonly workspaces: ReadonlyArray<Workspace> | null
  /** The zone and the moment a time is checked in (the browser's); unchecked without them. */
  readonly clock?: { readonly zone: string; readonly now: number } | undefined
}

const issue = (section: SectionId, text: Text): EditorIssue => ({ section, text })

/**
 * What the editor holds lacks to be saved, section by section, in their order: a name, an event,
 * every event known to Daive, every condition with a value on a field its event has, a cap of a day
 * that reads, an action that exists and plugs onto its events' targets, its inputs taken from fields
 * they have. Nothing that depends on what is still read. Pure.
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
    if (editing.workspace === null && !worksNowhere(editing, context.launchables)) {
      found.push(issue("where", text("issue.scheduleWorkspace")))
    }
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
        const kind = kinds?.find((one) => one.name === event.name)
        if (kind !== undefined && !Object.hasOwn(kind.data.record, field)) {
          found.push(issue("events", text("issue.conditionGone", { field })))
        }
      }
    }
    if (editing.perDay.trim() !== "" && perDayOf(editing) === null) {
      const { min, max } = AUTOMATIONS_PER_RULE_DAY
      found.push(issue("pace", text("issue.perDay", { min, max })))
    }
  }
  const subject = editing.subject
  if (subject === null) found.push(issue("action", text("issue.action")))
  else if (context.launchables !== null) {
    const launchable = launchableOf(context.launchables, subject)
    for (const input of launchable === undefined ? [] : unfitInputs(launchable, editing.inputs)) {
      const name = isLiteral(input.label) ? input.label.literal : input.name
      found.push(issue("action", text("issue.inputWrong", { input: name })))
    }
    if (launchable === undefined) found.push(issue("action", text("issue.actionGone")))
    else if (kinds !== null) {
      if (editing.trigger === "event") {
        const watched = kindsWatched(editing, kinds)
        for (const { input, field } of lostInputsFrom(launchable, editing.inputsFrom, watched)) {
          const name = isLiteral(input.label) ? input.label.literal : input.name
          found.push(issue("action", text("issue.inputFromGone", { input: name, field })))
        }
      }
      const entities = entitiesOf(editing, kinds)
      if (offeredLaunchables([launchable], entities).length === 0) {
        found.push(issue("action", text("issue.actionNotOffered")))
      }
      if (
        editing.workspace !== null &&
        watchesUntargeted(entities) &&
        context.workspaces !== null &&
        !worksIn(launchable, editing.workspace, context.workspaces)
      ) {
        const names = (launchable.workspaces ?? []).map((one) => one.name).join(", ")
        found.push(issue("where", text("issue.elsewhere", { workspaces: names })))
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
