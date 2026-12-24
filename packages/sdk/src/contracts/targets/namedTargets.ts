import { Effect } from "effect"
import { ANY_KIND, type FieldType, isListType, isRecordType } from "../values/FieldType.ts"
import type { LabelledRef, Value } from "../values/Value.ts"
import type { TargetSummary } from "./Target.ts"

/** A text written where a type says a target: a reference or a URL, still to be read. */
export interface NamedTarget {
  readonly text: string
  /** The kind the type wants, `*` for any. */
  readonly kind: string
  /** Its place in the value (`findings.0.issue`); `""` for the value itself. */
  readonly at: string
}

/**
 * `value` with each text written where `type` says a target replaced by what `target` gives of it,
 * at any depth of its objects and lists; the text stays where it gives nothing. Pure.
 */
export const withNamedTargets = (
  type: FieldType,
  value: Value,
  target: (named: NamedTarget) => LabelledRef | undefined,
  at = "",
): Value => {
  const inside = (name: string | number) => (at === "" ? String(name) : `${at}.${name}`)
  if (isListType(type)) {
    if (!Array.isArray(value)) return value
    return (value as ReadonlyArray<Value>).map((one, index) =>
      withNamedTargets(type.list, one, target, inside(index)),
    )
  }
  if (isRecordType(type)) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return value
    return Object.fromEntries(
      Object.entries(value as { readonly [name: string]: Value }).map(([name, one]) => {
        const field = Object.hasOwn(type.record, name) ? type.record[name] : undefined
        return [
          name,
          field === undefined ? one : withNamedTargets(field, one, target, inside(name)),
        ]
      }),
    )
  }
  if (typeof type !== "object" || !("target" in type) || typeof value !== "string") return value
  return target({ text: value, kind: type.target, at }) ?? value
}

/** What a value becomes once its targets are read, and those that name none. */
export interface ReadTargets {
  readonly value: Value
  /** The texts no target answers to: they stay in `value`, which then does not fit its type. */
  readonly unknown: ReadonlyArray<NamedTarget>
}

/**
 * `value` with the targets it names read by `parse` (`Catalog.parse`), wherever `type` holds a
 * target: itself, in a list, in an object, at any depth. A text that reads as several targets is
 * the one of the kind its type wants, else the first, and each text is read once per kind. The one way a
 * reference written by a model, a script or an agent becomes a target.
 */
export const readTargets = <E, R>(
  type: FieldType,
  value: Value,
  parse: (text: string, kind: string) => Effect.Effect<ReadonlyArray<TargetSummary>, E, R>,
): Effect.Effect<ReadTargets, E, R> =>
  Effect.gen(function* () {
    const named: Array<NamedTarget> = []
    withNamedTargets(type, value, (one) => {
      named.push(one)
      return undefined
    })
    if (named.length === 0) return { value, unknown: [] }
    const read: Record<string, ReadonlyArray<TargetSummary>> = {}
    const keyOf = ({ text, kind }: NamedTarget) => `${kind} ${text}`
    for (const one of named) {
      const key = keyOf(one)
      if (!Object.hasOwn(read, key)) read[key] = yield* parse(one.text, one.kind)
    }
    const found = (one: NamedTarget): LabelledRef | undefined => {
      const { kind } = one
      const all = read[keyOf(one)] ?? []
      const target = all.find(({ ref }) => kind === ANY_KIND || ref.kind === kind) ?? all[0]
      return target === undefined
        ? undefined
        : { kind: target.ref.kind, id: target.ref.id, label: target.label }
    }
    return {
      value: withNamedTargets(type, value, found),
      unknown: named.filter((one) => found(one) === undefined),
    }
  })
