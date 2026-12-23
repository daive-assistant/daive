import {
  alwaysAt,
  type CatalogSnapshot,
  type FieldType,
  type FilterField,
  type FilterGrammar,
  type FilterSubject,
  isListType,
  isLiteral,
  isRecordType,
  isRequired,
  isRequiredField,
  launchableIn,
  lowestTrust,
  parseSubjectKey,
  type SubjectValue,
  type Text,
  type Trust,
  textOf,
  typeAt,
  VARIABLES_HEAD,
  type Value,
  variableImportsOf,
  variableRef,
  variablesReferenced,
  variableTrust,
} from "@daive/sdk/contracts"

import {
  type ActionStep,
  allSteps,
  childrenOf,
  type Given,
  type Step,
  type WorkflowDocument,
} from "./document.ts"

/** What a path reads under a value: the SDK's, the same as in a Markdown template. */
export { valueAt } from "@daive/sdk/contracts"

/**
 * The threads between steps, without a language: a reference `{{ head.path }}` reads a value the
 * workflow knows when the step begins. Heads: `input.<name>`, `target`, `target.<field>`, `item`,
 * `item.<field>`, `turn`, `<step>.<output>`, and `vars.<name>`, a variable of the project (but in a
 * workflow that already has a step called `vars`: there it is that step).
 *
 * 1. A string that is only one reference is the typed value; otherwise each reference in it becomes
 *    its text (`textOf`).
 * 2. In an array, a reference to a list is spread.
 * 3. A dot on a list of records takes that field of each: `{{ review.findings.file }}`; when that
 *    field is a list, theirs are put together.
 * 4. A step of an `each`, read from outside, is the list of its results, in order, without the
 *    empty ones, flattened. A step of a `repeat`, read from outside, is its last turn's.
 * 5. Every step has `ok` (always sure) and `error`. An `ask` has `choice` and its fields. A `wait`
 *    has `met` (its condition, or `false` at `upTo`) and the fields of the target read at its end.
 * 6. The trust of a value is the lowest of what it mixes (`lowestTrust`); what a child marked
 *    `readOutside` gives is `outside`.
 * 7. A step that takes up the session of an earlier one (`session`) gives that one's outputs again:
 *    from then on, `{{ grill.specification }}` is what the last such step that ended well gave, so
 *    that the next turn of a `repeat` reads it without a reference of its own. A session has one
 *    name, its first step's, and one present state. `grill.ok` and `grill.error` stay grill's own,
 *    and `{{ revise.specification }}` is what that step alone gave. Only a workflow with a
 *    `session` reads anything new.
 * 8. A step in an `if`, or that may fail with `continue`, is maybe empty: giving it to a required
 *    input is a problem.
 */

/** `{{ head.path }}`. */
export const REF = /\{\{\s*([a-z][a-z0-9-]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*\}\}/g

const LONE = /^\s*\{\{\s*([a-z][a-z0-9-]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*\}\}\s*$/

/** A reference, split: its head (`review`, `input`, `target`) and the path after it. */
export interface Ref {
  /** As written between the braces: `review.findings`. */
  readonly text: string
  readonly head: string
  readonly path: ReadonlyArray<string>
}

/** The reference `text` (`review.findings`) names. */
export const refOf = (text: string): Ref => {
  const [head = "", ...path] = text.split(".")
  return { text, head, path }
}

/** `{{ text }}`, as the editor writes a reference. */
export const refText = (text: string): string => `{{ ${text} }}`

/** The reference a string is, when it is only one. */
export const loneRef = (given: string): Ref | null => {
  const match = LONE.exec(given)
  return match === null ? null : refOf(match[1] ?? "")
}

/** Every reference a given value holds, at any depth, in order. */
export const refsIn = (given: Given): ReadonlyArray<Ref> => {
  if (typeof given === "string") return [...given.matchAll(REF)].map((m) => refOf(m[1] ?? ""))
  if (Array.isArray(given)) return given.flatMap(refsIn)
  if (typeof given === "object" && given !== null) return Object.values(given).flatMap(refsIn)
  return []
}

/** What the reference `{{ name }}` names, as a condition writes it: `-` is `_`, lower case. */
export const conditionName = (ref: string): string => ref.replace(/-/g, "_").toLowerCase()

// ——— Values ———

/** A value with who wrote it. */
export interface Trusted {
  readonly value: Value
  readonly trust: Trust
}

/** Nothing: a reference to nothing, a skipped step. It fills no input. */
export const EMPTY: Trusted = { value: null, trust: "own" }

const isRecordValue = (value: Value): value is { readonly [key: string]: Value } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * The value `given` stands for, each reference read by `read` (`null`: nothing, rule 1); its trust
 * is the lowest of what it mixes (rule 6).
 */
export const resolve = (given: Given, read: (ref: Ref) => Trusted | null): Trusted => {
  if (typeof given === "string") {
    const lone = loneRef(given)
    if (lone !== null) return read(lone) ?? EMPTY
    const trusts: Array<Trust> = []
    const text = given.replace(REF, (_, name: string) => {
      const found = read(refOf(name)) ?? EMPTY
      trusts.push(found.trust)
      return textOf(found.value)
    })
    return { value: text, trust: lowestTrust(trusts) }
  }
  if (Array.isArray(given)) {
    const items: Array<Value> = []
    const trusts: Array<Trust> = []
    for (const one of given) {
      const found = resolve(one, read)
      trusts.push(found.trust)
      if (typeof one === "string" && loneRef(one) !== null && Array.isArray(found.value)) {
        items.push(...found.value)
      } else {
        items.push(found.value)
      }
    }
    return { value: items, trust: lowestTrust(trusts) }
  }
  if (isRecordValue(given)) {
    const record: Record<string, Value> = {}
    const trusts: Array<Trust> = []
    for (const [key, one] of Object.entries(given)) {
      const found = resolve(one, read)
      trusts.push(found.trust)
      record[key] = found.value
    }
    return { value: record, trust: lowestTrust(trusts) }
  }
  return { value: given, trust: "own" }
}

const isEmptyValue = (value: Value): boolean =>
  value === null || value === "" || (Array.isArray(value) && value.length === 0)

/**
 * A step of an `each`, read from outside: its results in order, without the empty ones,
 * flattened one level (rule 4), at the lowest trust of those kept.
 */
export const gathered = (results: ReadonlyArray<Trusted | null>): Trusted => {
  const kept = results.filter((one): one is Trusted => one !== null && !isEmptyValue(one.value))
  return {
    value: kept.flatMap((one) => (Array.isArray(one.value) ? one.value : [one.value])),
    trust: lowestTrust(kept.map((one) => one.trust)),
  }
}

/** A step of a `repeat`, read from outside: its last turn's (rule 4). */
export const lastTurn = (turns: ReadonlyArray<Trusted | null>): Trusted => turns.at(-1) ?? EMPTY

/** A value a child gave: `outside` when the child read outside, else as it said (rule 6). */
export const childTrust = (trust: Trust, readOutside: boolean): Trust =>
  readOutside ? "outside" : trust

// ——— What a step knows ———

/** A reference a step may read, with what it is. */
export interface Known {
  /** `review.findings`, `input.focus`, `target.pipeline`. */
  readonly ref: string
  readonly label: string
  readonly type: FieldType
  /** It always holds a value when the step begins (rule 8). */
  readonly sure: boolean
  /**
   * It is not sure only because it is, or is in, a field its object may leave out: the object
   * itself is there. It is worth a word (`adviceOf`), not a problem.
   */
  readonly optional?: true
  readonly trust: Trust
}

const labelOf = (text: Text, fallback: string): string =>
  isLiteral(text) ? text.literal : fallback

/** How a step's own values are seen from where they are read. */
type Seen = "plain" | "list" | "last"

interface Reading {
  readonly seen: Seen
  /** In an `if`, or under a step that may fail and continue: maybe empty. */
  readonly maybe: boolean
}

const PLAIN: Reading = { seen: "plain", maybe: false }

const seenType = (type: FieldType, seen: Seen): FieldType =>
  seen !== "list" || isListType(type) ? type : { list: type }

/** The fields of the workflow's target, when it has one kind; the shared ones of several. */
const targetFields = (
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<{ name: string; label: string; type: FieldType; trust: Trust }> => {
  const kinds = [...new Set((document.bindings ?? []).map((binding) => binding.kind))]
  const infos = kinds.map((kind) => catalog.targetKinds.find((one) => one.kind === kind))
  const [first] = infos
  if (first === undefined || infos.some((one) => one === undefined)) return []
  return first.fields
    .filter((field) =>
      infos.every((info) => info?.fields.some((other) => other.name === field.name)),
    )
    .map((field) => ({
      name: field.name,
      label: labelOf(field.label, field.name),
      type: field.type,
      trust: field.trust,
    }))
}

/** The kind of the workflow's target: its one kind, `*` for several, `null` for none. */
export const targetKindOf = (document: WorkflowDocument): string | null => {
  const kinds = [...new Set((document.bindings ?? []).map((binding) => binding.kind))]
  return kinds.length === 0 ? null : kinds.length === 1 ? (kinds[0] ?? null) : "*"
}

/** What a step gives once done, as its own reader sees it (no rule 4 nor 8 yet). */
const ownValues = (
  step: Step,
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<Omit<Known, "ref"> & { readonly name: string }> => {
  const base = [
    { name: "ok", label: "ok", type: "boolean" as FieldType, sure: true, trust: "own" as Trust },
    {
      name: "error",
      label: "error",
      type: "text" as FieldType,
      sure: false,
      trust: "own" as Trust,
    },
  ]
  switch (step.kind) {
    case "action": {
      const subject = parseSubjectKey(step.action)
      const action = subject === null ? null : launchableIn(catalog, subject)
      return [
        ...base,
        ...(action?.outputs ?? []).map((output) => ({
          name: output.name,
          label: labelOf(output.label, output.name),
          type: output.type,
          sure: isRequired(output),
          trust: output.trust ?? "own",
        })),
      ]
    }
    case "function": {
      const fn = catalog.functions.find((one) => one.id === step.function)
      return [
        ...base,
        ...(fn?.outputs ?? []).map((output) => ({
          name: output.name,
          label: labelOf(output.label, output.name),
          type: output.type,
          sure: isRequired(output),
          trust: output.trust ?? fn?.trust ?? "own",
        })),
      ]
    }
    case "code":
      return [
        ...base,
        ...(step.outputs ?? []).map((output) => ({
          name: output.name,
          label: labelOf(output.label, output.name),
          type: output.type,
          sure: isRequired(output),
          // What it was given, or read by itself, may be anybody's.
          trust: "outside" as Trust,
        })),
      ]
    case "event":
      return base
    case "ask":
      return [
        ...base,
        {
          name: "choice",
          label: "choice",
          type:
            step.choices === undefined || step.choices.length === 0
              ? "string"
              : { choice: step.choices.map((one) => one.name) },
          sure: true,
          trust: "own",
        },
        ...(step.fields ?? []).map((field) => ({
          name: field.name,
          label: labelOf(field.label, field.name),
          type: field.type,
          sure: isRequired(field) || field.default !== undefined,
          trust: "own" as Trust,
        })),
      ]
    case "wait":
      return [
        ...base,
        { name: "met", label: "met", type: "boolean", sure: true, trust: "own" },
        ...targetFields(document, catalog).map((field) => ({ ...field, sure: false })),
      ]
    default:
      return base
  }
}

/** How sure a field in `known` is, when the objects on the way to it always hold it or not. */
const sureOf = (known: Known, always: boolean): Pick<Known, "sure" | "optional"> =>
  known.sure && !always ? { sure: false, optional: true } : { sure: known.sure }

/** A name a reference may follow a dot with. */
const FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/

/** `known`, and each field of it when it is an object, at any depth: sure when every object says so. */
const withFields = (known: Known): ReadonlyArray<Known> => {
  const { type } = known
  if (!isRecordType(type)) return [known]
  return [
    known,
    ...Object.entries(type.record).flatMap(([name, field]) =>
      FIELD.test(name)
        ? withFields({
            ...known,
            ref: `${known.ref}.${name}`,
            label: `${known.label} · ${type.about?.[name]?.label ?? name}`,
            type: field,
            ...sureOf(known, isRequiredField(type, name)),
          })
        : [],
    ),
  ]
}

/** What `step`, done before, lets a later step read, with the steps inside it (rules 4, 5, 8). */
const exposed = (
  step: Step,
  reading: Reading,
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<Known> => {
  const maybe = reading.maybe || step.ifFails === "continue"
  const own = ownValues(step, document, catalog).flatMap((value) =>
    withFields({
      ref: `${step.id}.${value.name}`,
      label: `${step.label ?? step.id} · ${value.label}`,
      type: seenType(value.type, reading.seen),
      sure: value.name === "ok" ? true : value.sure && !maybe,
      trust: value.trust,
    }),
  )
  const inner: Reading =
    step.kind === "if"
      ? { ...reading, maybe: true }
      : step.kind === "each"
        ? { seen: "list", maybe }
        : step.kind === "repeat"
          ? { seen: reading.seen === "list" ? "list" : "last", maybe }
          : { ...reading, maybe }
  return [
    ...own,
    ...childrenOf(step).flatMap((child) =>
      child.steps.flatMap((one) => exposed(one, inner, document, catalog)),
    ),
  ]
}

/** The lists of steps from the top down to `id`'s, with its place in each; `null`: not there. */
interface Level {
  readonly steps: ReadonlyArray<Step>
  readonly index: number
  /** The block the list belongs to (`null` at the top). */
  readonly block: Step | null
}

export const levelsOf = (
  steps: ReadonlyArray<Step>,
  id: string,
  block: Step | null = null,
): ReadonlyArray<Level> | null => {
  for (const [index, step] of steps.entries()) {
    if (step.id === id) return [{ steps, index, block }]
    for (const child of childrenOf(step)) {
      const below = levelsOf(child.steps, id, step)
      if (below !== null) return [{ steps, index, block }, ...below]
    }
  }
  return null
}

/** A step done before another, and whether an `each` that is over holds it (one per item). */
export interface Before {
  readonly step: Step
  readonly inEach: boolean
}

/**
 * The steps done before the step `id` begins, those inside the blocks before it included: what a
 * `session` may name, but one an `each` that is over holds, which is one session per item.
 */
export const stepsBefore = (document: WorkflowDocument, id: string): ReadonlyArray<Before> => {
  const inside = (steps: ReadonlyArray<Step>, inEach: boolean): ReadonlyArray<Before> =>
    steps.flatMap((step) => [
      { step, inEach },
      ...childrenOf(step).flatMap((child) => inside(child.steps, inEach || step.kind === "each")),
    ])
  return (levelsOf(document.steps, id) ?? []).flatMap((level) =>
    inside(level.steps.slice(0, level.index), false),
  )
}

/** Whether a message can take up the session a run of `action` opens (`ActionKind.continue`). */
export const canContinue = (catalog: CatalogSnapshot, action: string): boolean => {
  const subject = parseSubjectKey(action)
  return catalog.actionKinds.some((one) => one.kind === subject?.kind && one.continues === true)
}

/** The steps whose session the step `id` may take up, each the one that opened it. */
export const sessionsBefore = (
  document: WorkflowDocument,
  id: string,
  catalog: CatalogSnapshot,
): ReadonlyArray<ActionStep> =>
  stepsBefore(document, id).flatMap(({ step, inEach }) =>
    !inEach &&
    step.kind === "action" &&
    step.session === undefined &&
    canContinue(catalog, step.action)
      ? [step]
      : [],
  )

/** What `ref` reads among `known`: the longest known prefix, then the path under it. */
export const knownRef = (known: ReadonlyArray<Known>, ref: Ref): Known | null => {
  const parts = [ref.head, ...ref.path]
  for (let size = parts.length; size > 0; size--) {
    const prefix = parts.slice(0, size).join(".")
    const found = known.find((one) => one.ref === prefix)
    if (found === undefined) continue
    const path = parts.slice(size)
    const type = typeAt(found.type, path)
    return type === null
      ? null
      : { ...found, ref: ref.text, type, ...sureOf(found, alwaysAt(found.type, path)) }
  }
  return null
}

/** Whether `vars` names the variables of the project in `document`: no step of it took the name. */
export const readsVariables = (document: WorkflowDocument): boolean =>
  !allSteps(document.steps).some(({ step }) => step.id === VARIABLES_HEAD)

/** What the workflow knows before any step: its inputs, the project's variables, its target and the target's fields. */
const knownAtStart = (document: WorkflowDocument, catalog: CatalogSnapshot): Array<Known> => {
  const known: Array<Known> = (document.inputs ?? []).flatMap((input) =>
    withFields({
      ref: `input.${input.name}`,
      label: labelOf(input.label, input.name),
      type: input.type,
      sure: isRequired(input) || input.default !== undefined,
      trust: "own",
    }),
  )
  if (readsVariables(document)) {
    for (const variable of catalog.variables) {
      known.push(
        ...withFields({
          ref: variableRef(variable.name),
          label: variable.name,
          type: variable.type,
          sure: true,
          trust: variableTrust(variable),
        }),
      )
    }
  }
  const kind = targetKindOf(document)
  if (kind !== null) {
    known.push({ ref: "target", label: "target", type: { target: kind }, sure: true, trust: "own" })
    for (const field of targetFields(document, catalog)) {
      known.push({
        ref: `target.${field.name}`,
        label: field.label,
        type: field.type,
        sure: false,
        trust: field.trust,
      })
    }
  }
  return known
}

/**
 * Every reference the step `id` may read when it begins: the workflow's inputs and target, the
 * steps done before it (those of the blocks it is in, and the blocks before them, read as rule 4
 * says), `item` inside an `each` and `turn` inside a `repeat`. Empty when no step is called `id`.
 */
export const knownAt = (
  document: WorkflowDocument,
  id: string,
  catalog: CatalogSnapshot,
): ReadonlyArray<Known> => {
  const levels = levelsOf(document.steps, id)
  if (levels === null) return []
  const known = knownAtStart(document, catalog)
  for (const level of levels) {
    const block = level.block
    if (block?.kind === "each") {
      const list = loneRef(block.of)
      const found = list === null ? null : knownRef(known, list)
      const item = found !== null && isListType(found.type) ? found.type.list : null
      if (item !== null) {
        known.push({
          ref: "item",
          label: "item",
          type: item,
          sure: true,
          trust: found?.trust ?? "own",
        })
        if (isRecordType(item)) {
          for (const [name, type] of Object.entries(item.record)) {
            known.push(
              ...withFields({
                ref: `item.${name}`,
                label: item.about?.[name]?.label ?? name,
                type,
                sure: isRequiredField(item, name),
                trust: found?.trust ?? "own",
              }),
            )
          }
        }
      }
    }
    if (block?.kind === "repeat") {
      known.push({ ref: "turn", label: "turn", type: "number", sure: true, trust: "own" })
    }
    for (const before of level.steps.slice(0, level.index)) {
      known.push(...exposed(before, PLAIN, document, catalog))
    }
  }
  return known
}

/** What a block's condition read after a turn (`repeat.until`) may read: before it, and inside. */
export const knownInside = (
  document: WorkflowDocument,
  block: Step,
  catalog: CatalogSnapshot,
): ReadonlyArray<Known> => [
  ...knownAt(document, block.id, catalog),
  ...(block.kind === "repeat"
    ? [
        {
          ref: "turn",
          label: "turn",
          type: "number" as FieldType,
          sure: true,
          trust: "own" as Trust,
        },
      ]
    : []),
  ...childrenOf(block).flatMap((child) =>
    child.steps.flatMap((one) => exposed(one, PLAIN, document, catalog)),
  ),
]

/** What the workflow's outputs may read: everything, once every step is done. */
export const knownAtEnd = (
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<Known> => [
  ...knownAtStart(document, catalog),
  ...document.steps.flatMap((one) => exposed(one, PLAIN, document, catalog)),
]

// ——— Conditions ———

const fieldsOf = (known: Known): ReadonlyArray<FilterField> => {
  const name = conditionName(known.ref)
  const type = known.type
  if (isListType(type)) return [{ name: `${name}.count`, type: "number" }]
  if (type === "boolean") return [{ name, type: "flag" }]
  if (type === "number" || type === "integer") return [{ name, type: "number" }]
  if (type === "branch" || type === "path") return [{ name, type: "glob" }]
  if (type === "string" || type === "text" || type === "markdown" || type === "url") {
    return [{ name, type: "contains" }]
  }
  if (typeof type === "object" && "choice" in type) {
    return [{ name, type: "choice", choices: type.choice }]
  }
  return []
}

/**
 * The grammar of a condition (`when`, `until`), made of what is known: a boolean is a flag, a choice
 * a choice, a number a number, a text `contains`, a branch or a path a glob, a list its `.count`.
 * A step's `-` is written `_` there (`fix_ci.ok`).
 */
export const grammarOf = (known: ReadonlyArray<Known>): FilterGrammar => {
  const fields = new Map<string, FilterField>()
  for (const one of known) {
    for (const field of fieldsOf(one)) if (!fields.has(field.name)) fields.set(field.name, field)
  }
  return { fields: [...fields.values()] }
}

/** A value as a condition reads it: a record or a list of records as text. */
const subjectValueOf = (value: Value): SubjectValue => {
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) return value.map((one) => textOf(one))
  return textOf(value)
}

/**
 * The values of a condition's fields among `known`, by their name in the condition (a list by its
 * `.count`), each read by `read`: what the engine judges a condition on, and what the bench says
 * it is worth now.
 */
export const conditionSubject = (
  known: ReadonlyArray<Known>,
  read: (ref: Ref) => Trusted | null,
): FilterSubject => {
  const subject: Record<string, SubjectValue> = {}
  for (const one of known) {
    const value = read(refOf(one.ref))?.value ?? null
    const name = conditionName(one.ref)
    // As in the grammar, the first of a name is the one it reads.
    if (Object.hasOwn(subject, name) || Object.hasOwn(subject, `${name}.count`)) continue
    if (isListType(one.type)) {
      subject[`${name}.count`] = Array.isArray(value) ? value.length : null
    } else {
      subject[name] = subjectValueOf(value)
    }
  }
  return subject
}

/** The grammar of a `wait`'s condition: the target's fields only. */
export const waitGrammarOf = (known: ReadonlyArray<Known>): FilterGrammar =>
  grammarOf(known.filter((one) => one.ref.startsWith("target.")))

// ——— Renaming ———

/**
 * A word of a condition: what comes before it, the `-` that negates it, the name it reads, then its
 * sign and its value, quoted parts whole (what is between quotes is never read as a name).
 */
const CONDITION_WORD =
  /(^|[\s()])(-?)([A-Za-z_][A-Za-z0-9_.]*)(?:([:><])((?:"(?:\\.|[^"\\])*"|[^\s()"])*))?/g

/** `text` with each word that reads a value rewritten; what cannot be read stays as it is. */
const mapCondition = (
  text: string,
  change: (name: string, value: string) => { readonly name: string; readonly value: string },
): string =>
  text.replace(
    CONDITION_WORD,
    (_, before: string, not: string, name: string, sign?: string, value: string = "") => {
      const next = change(name, value)
      return `${before}${not}${next.name}${sign === undefined ? "" : `${sign}${next.value}`}`
    },
  )

/** What is after `path` in `name` (`.count`), `null` when `name` does not read `path`. */
const under = (name: string, path: string): string | null =>
  name === path ? "" : name.startsWith(`${path}.`) ? name.slice(path.length) : null

/** What changes in a document: its steps' ids, its given values, its conditions. */
interface Rewrite {
  readonly id: (id: string) => string
  readonly text: (text: string) => string
  readonly condition: (text: string) => string
}

const rewriteGiven = (given: Given, by: Rewrite): Given => {
  if (typeof given === "string") return by.text(given)
  if (Array.isArray(given)) return given.map((one) => rewriteGiven(one, by))
  if (isRecordValue(given)) return rewriteRecord(given, by)
  return given
}

const rewriteRecord = (record: { readonly [key: string]: Given }, by: Rewrite) =>
  Object.fromEntries(Object.entries(record).map(([key, one]) => [key, rewriteGiven(one, by)]))

const rewriteSteps = (steps: ReadonlyArray<Step>, by: Rewrite): ReadonlyArray<Step> =>
  steps.map((step) => rewriteStep(step, by))

const rewriteStep = (step: Step, by: Rewrite): Step => {
  const id = by.id(step.id)
  switch (step.kind) {
    case "action":
      return {
        ...step,
        id,
        ...(step.session === undefined ? {} : { session: by.id(step.session) }),
        ...(step.message === undefined ? {} : { message: by.text(step.message) }),
        ...(step.target === undefined ? {} : { target: by.text(step.target) }),
        ...(step.inputs === undefined ? {} : { inputs: rewriteRecord(step.inputs, by) }),
      }
    case "function":
      return {
        ...step,
        id,
        ...(step.target === undefined ? {} : { target: by.text(step.target) }),
        ...(step.inputs === undefined ? {} : { inputs: rewriteRecord(step.inputs, by) }),
      }
    case "code":
    case "event":
      return {
        ...step,
        id,
        ...(step.inputs === undefined ? {} : { inputs: rewriteRecord(step.inputs, by) }),
      }
    case "ask":
      return {
        ...step,
        id,
        question: by.text(step.question),
        ...(step.show === undefined ? {} : { show: by.text(step.show) }),
      }
    case "wait":
      return {
        ...step,
        id,
        ...(step.until === undefined ? {} : { until: by.condition(step.until) }),
        ...(step.fresh === undefined
          ? {}
          : { fresh: { ...step.fresh, since: by.id(step.fresh.since) } }),
      }
    case "if":
      return {
        ...step,
        id,
        cases: step.cases.map((one) => ({
          ...one,
          when: by.condition(one.when),
          steps: rewriteSteps(one.steps, by),
        })),
        ...(step.otherwise === undefined ? {} : { otherwise: rewriteSteps(step.otherwise, by) }),
      }
    case "parallel":
      return {
        ...step,
        id,
        branches: step.branches.map((one) => ({ ...one, steps: rewriteSteps(one.steps, by) })),
      }
    case "each":
      return { ...step, id, of: by.text(step.of), steps: rewriteSteps(step.steps, by) }
    case "repeat":
      return {
        ...step,
        id,
        until: by.condition(step.until),
        steps: rewriteSteps(step.steps, by),
      }
  }
}

const rewrite = (document: WorkflowDocument, by: Rewrite): WorkflowDocument => ({
  ...document,
  steps: rewriteSteps(document.steps, by),
  ...(document.outputs === undefined
    ? {}
    : {
        outputs: Object.fromEntries(
          Object.entries(document.outputs).map(([name, given]) => [name, by.text(given)]),
        ),
      }),
})

const same = (text: string): string => text

/**
 * The document where what is read as `from` is read as `to`, a value (`input.focus`, `ask.note`)
 * or a step (`review`) with all it gave: references in values, targets, lists, questions and
 * outputs, and conditions. What `from` names itself keeps its name.
 */
export const renameReads = (
  document: WorkflowDocument,
  from: string,
  to: string,
): WorkflowDocument =>
  rewrite(document, {
    id: same,
    text: (text) =>
      text.replace(REF, (whole, name: string) => {
        const rest = under(name, from)
        return rest === null ? whole : refText(`${to}${rest}`)
      }),
    condition: (text) =>
      mapCondition(text, (name, value) => {
        const rest = under(name.toLowerCase(), conditionName(from))
        return { name: rest === null ? name : `${conditionName(to)}${rest}`, value }
      }),
  })

/**
 * The document with the step `from` called `to`, and every thread to it following
 * (`renameReads`), `fresh.since` and `session` included.
 */
export const renameStep = (
  document: WorkflowDocument,
  from: string,
  to: string,
): WorkflowDocument =>
  rewrite(renameReads(document, from, to), {
    id: (id) => (id === from ? to : id),
    text: same,
    condition: same,
  })

const unquoted = (value: string): string => value.replace(/^"(.*)"$/s, "$1").toLowerCase()

/** Whether a condition's word is about the answer `answer` of the question `step`. */
const isAnswer = (step: string, answer: string, name: string, value: string): boolean =>
  name.toLowerCase() === conditionName(`${step}.choice`) && unquoted(value) === answer

/** The document where the conditions on the answer `from` of the question `step` are on `to`. */
export const renameAnswer = (
  document: WorkflowDocument,
  step: string,
  from: string,
  to: string,
): WorkflowDocument =>
  rewrite(document, {
    id: same,
    text: same,
    condition: (text) =>
      mapCondition(text, (name, value) => ({
        name,
        value: isAnswer(step, from, name, value) ? to : value,
      })),
  })

/**
 * The variables of the project `document` uses, each once: those its references and its conditions
 * read, and those the code of its steps imports. `names`: those of the project, which a condition
 * names in lower case; one that is not there is told as it is written.
 */
export const variablesUsed = (
  document: WorkflowDocument,
  names: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const used = new Set<string>()
  if (readsVariables(document)) {
    rewrite(document, {
      id: same,
      text: (text) => {
        for (const name of variablesReferenced(text)) used.add(name)
        return text
      },
      condition: (text) =>
        mapCondition(text, (name, value) => {
          const [head, written] = name.split(".")
          if (head?.toLowerCase() === VARIABLES_HEAD && written !== undefined) {
            used.add(names.find((one) => conditionName(one) === conditionName(written)) ?? written)
          }
          return { name, value }
        }),
    })
  }
  for (const { step } of allSteps(document.steps)) {
    if (step.kind !== "code") continue
    for (const name of variableImportsOf(step.code.join("\n")).names) used.add(name)
  }
  return [...used]
}

// ——— Who reads what ———

/** What reads a value: steps, by where they are in the document, and outputs of the workflow. */
export interface Readers {
  readonly steps: ReadonlyArray<Step>
  readonly outputs: ReadonlyArray<string>
}

/** What a step reads itself, not the steps it holds: its values, then its conditions. */
const readsOf = (
  step: Step,
): { readonly given: ReadonlyArray<Given>; readonly conditions: ReadonlyArray<string> } => {
  switch (step.kind) {
    case "action":
      return {
        given: [step.target ?? "", step.message ?? "", ...Object.values(step.inputs ?? {})],
        conditions: [],
      }
    case "function":
      return { given: [step.target ?? "", ...Object.values(step.inputs ?? {})], conditions: [] }
    case "code":
    case "event":
      return { given: Object.values(step.inputs ?? {}), conditions: [] }
    case "ask":
      return { given: [step.question, step.show ?? ""], conditions: [] }
    case "wait":
      return { given: [], conditions: [step.until ?? ""] }
    case "if":
      return { given: [], conditions: step.cases.map((one) => one.when) }
    case "parallel":
      return { given: [], conditions: [] }
    case "each":
      return { given: [step.of], conditions: [] }
    case "repeat":
      return { given: [], conditions: [step.until] }
  }
}

const readsIn = (text: string, reads: (name: string, value: string) => boolean): boolean => {
  let found = false
  mapCondition(text, (name, value) => {
    found ||= reads(name, value)
    return { name, value }
  })
  return found
}

/** What reads the value at `path` (`input.focus`, `ask.note`), or anything under it. */
export const readersOf = (document: WorkflowDocument, path: string): Readers => {
  const reads = (given: Given) => refsIn(given).some((ref) => under(ref.text, path) !== null)
  return {
    steps: allSteps(document.steps).flatMap(({ step }) => {
      const { given, conditions } = readsOf(step)
      return given.some(reads) ||
        (step.kind === "action" && step.session === path) ||
        conditions.some((text) =>
          readsIn(text, (name) => under(name.toLowerCase(), conditionName(path)) !== null),
        )
        ? [step]
        : []
    }),
    outputs: Object.entries(document.outputs ?? {}).flatMap(([name, given]) =>
      reads(given) ? [name] : [],
    ),
  }
}

/** The steps whose conditions are on the answer `answer` of the question `step`. */
export const answerReadersOf = (
  document: WorkflowDocument,
  step: string,
  answer: string,
): Readers => ({
  steps: allSteps(document.steps).flatMap(({ step: one }) =>
    readsOf(one).conditions.some((text) =>
      readsIn(text, (name, value) => isAnswer(step, answer, name, value)),
    )
      ? [one]
      : [],
  ),
  outputs: [],
})
