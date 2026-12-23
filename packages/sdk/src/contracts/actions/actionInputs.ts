// What an action field holds and checks: the action it picks among those a catalog offers, the
// inputs a person fixes, and where each other input comes from. Every function here is pure: the
// catalog comes in. Shared by the core's automation editor and the plugins that pick an action.

import type { EventKind } from "../events/Event.ts"
import { bindingFor } from "../launch/plan.ts"
import { WORKSPACE_KIND } from "../targets/coreKinds.ts"
import {
  assignable,
  type FieldType,
  isFileType,
  isListType,
  isRecordType,
  isTextType,
  someType,
} from "../values/FieldType.ts"
import { type Value, valueIssues } from "../values/Value.ts"
import {
  effectiveBindings,
  type Launchable,
  needsNoTarget,
  type Subject,
  subjectKey,
} from "./Action.ts"
import { targetFills } from "./bindings.ts"
import type { InputSpec } from "./Specs.ts"

/** What an action field edits: the action picked (`null` until then) and the inputs fixed, by name. */
export interface ActionValue {
  readonly subject: Subject | null
  readonly inputs: Readonly<Record<string, Value>>
  /** Inputs taken from the event that starts it (`RuleSpec.inputsFrom`), for what starts on one. */
  readonly inputsFrom?: Readonly<Record<string, string>> | undefined
}

/** The kind of target a launch of the rule is on, for an event on `entity` (none: a workspace). */
const targetKindOf = (entity: string | null): string => entity ?? WORKSPACE_KIND

/**
 * Whether `launchable` plugs onto the target of an event on `entity` (none: a workspace, or nothing
 * for an action that needs no target).
 */
const plugsOnto = (launchable: Launchable, entity: string | null): boolean => {
  if (entity === null && needsNoTarget(launchable)) return true
  const kind = targetKindOf(entity)
  return effectiveBindings(launchable).some(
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

/** The action picked: the inputs given that it no longer declares dropped. Pure. */
export const withSubject = <T extends ActionValue>(
  value: T,
  subject: Subject,
  launchable: Launchable | undefined,
): T => {
  const kept = <V>(inputs: Readonly<Record<string, V>>): Readonly<Record<string, V>> =>
    Object.fromEntries(
      Object.entries(inputs).filter(([name]) =>
        launchable?.inputs.some((input) => input.name === name),
      ),
    )
  return {
    ...value,
    subject,
    inputs: kept(value.inputs),
    ...(value.inputsFrom === undefined ? {} : { inputsFrom: kept(value.inputsFrom) }),
  }
}

// ——— Inputs ———

/** A value an input can be fixed to here: a text, a number, yes or no, a choice, an object or a list. */
export type FixedControl =
  | { readonly _tag: "Text"; readonly multiline: boolean }
  | { readonly _tag: "Number" }
  | { readonly _tag: "Boolean" }
  | { readonly _tag: "Choice"; readonly choices: ReadonlyArray<string> }
  /** An object or a list, with the fields of the launch form (`inputFieldsOf`). */
  | { readonly _tag: "Fields" }

const isTarget = (type: FieldType): boolean => typeof type === "object" && "target" in type

/** The control that fixes `input`, or `null` for one only a launch can fill (a target, a file). */
export const fixedControlOf = (input: InputSpec): FixedControl | null => {
  const type = input.type
  if (isTextType(type)) {
    return {
      _tag: "Text",
      multiline: input.multiline === true || type === "text" || type === "markdown",
    }
  }
  if (type === "date" || type === "datetime") return { _tag: "Text", multiline: false }
  if (type === "number" || type === "integer") return { _tag: "Number" }
  if (type === "boolean") return { _tag: "Boolean" }
  if (typeof type === "object" && "choice" in type) return { _tag: "Choice", choices: type.choice }
  if (someType(type, isFileType)) return null
  if (isRecordType(type) || (isListType(type) && !isTarget(type.list))) return { _tag: "Fields" }
  return null
}

const fits = (input: InputSpec, value: Value): boolean =>
  valueIssues(input.type, value).length === 0

/**
 * The inputs fixed to an object or a list that does not fit its type yet (a field it needs is
 * empty): a rule or a schedule is not saved with one, which each launch would wait on. Pure.
 */
export const unfitInputs = (
  launchable: Pick<Launchable, "inputs">,
  inputs: Readonly<Record<string, Value>>,
): ReadonlyArray<InputSpec> =>
  launchable.inputs.filter((input) => {
    const value = Object.hasOwn(inputs, input.name) ? inputs[input.name] : undefined
    return value !== undefined && fixedControlOf(input)?._tag === "Fields" && !fits(input, value)
  })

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
    case "Fields":
      if (fallback !== undefined && fallback !== null && fits(input, fallback)) return fallback
      return isListType(input.type) ? [] : {}
  }
}

const without = <V>(held: Readonly<Record<string, V>>, name: string): Readonly<Record<string, V>> =>
  Object.fromEntries(Object.entries(held).filter(([one]) => one !== name))

/** The input `name` fixed to `value`: no longer taken from the event. Pure. */
export const withInput = <T extends ActionValue>(action: T, name: string, value: Value): T => ({
  ...action,
  inputs: { ...action.inputs, [name]: value },
  ...(action.inputsFrom === undefined ? {} : { inputsFrom: without(action.inputsFrom, name) }),
})

/** The input `name` taken from the event's `field`, or no longer (`null`): it is not fixed. Pure. */
export const withInputFrom = <T extends ActionValue>(
  action: T,
  name: string,
  field: string | null,
): T => ({
  ...action,
  inputs: without(action.inputs, name),
  inputsFrom: {
    ...without(action.inputsFrom ?? {}, name),
    ...(field === null ? {} : { [name]: field }),
  },
})

/**
 * The fields an input of `type` may be taken from, for a rule on `events`: those each of them has,
 * whose values the input accepts. None while no event is picked. Pure.
 */
export const eventFieldsFor = (
  events: ReadonlyArray<Pick<EventKind, "data">>,
  type: FieldType,
): ReadonlyArray<string> => {
  const [first, ...others] = events
  if (first === undefined) return []
  const accepts = ({ data }: Pick<EventKind, "data">, field: string) => {
    const from = Object.hasOwn(data.record, field) ? data.record[field] : undefined
    return from !== undefined && assignable(from, type)
  }
  return Object.keys(first.data.record).filter(
    (field) => accepts(first, field) && others.every((one) => accepts(one, field)),
  )
}

/** The inputs taken from a field that one of `events` does not have, or that no longer fits. Pure. */
export const lostInputsFrom = (
  { inputs }: Pick<Launchable, "inputs">,
  inputsFrom: Readonly<Record<string, string>>,
  events: ReadonlyArray<Pick<EventKind, "data">>,
): ReadonlyArray<{ readonly input: InputSpec; readonly field: string }> =>
  inputs.flatMap((input) => {
    const field = Object.hasOwn(inputsFrom, input.name) ? inputsFrom[input.name] : undefined
    return field === undefined || eventFieldsFor(events, input.type).includes(field)
      ? []
      : [{ input, field }]
  })

/** The input `name` no longer fixed: it comes from the target or its default again. Pure. */
export const withoutInput = <T extends ActionValue>(action: T, name: string): T => ({
  ...action,
  inputs: without(action.inputs, name),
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
      if (entity === null && needsNoTarget(launchable)) return false
      const kind = targetKindOf(entity)
      const binding = bindingFor(launchable, kind)
      return binding?.inputs?.[input.name] !== undefined || targetFills(kind, input)
    })
  if (fromTarget) return "target"
  return input.default === undefined ? "open" : "default"
}
