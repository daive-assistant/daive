// All the inputs, or all the outputs, of something as one JSON Schema: an object with a property
// for each, as `typeSchema.ts` writes a type. A property also says what the spec says beside its
// type: its label (`title`), its help or what it is (`description`), its `default`, and under
// `x-daive-…` what JSON Schema has no word for.

import { Schema } from "effect"
import { type FieldType, isRecordType, type RecordType } from "../values/FieldType.ts"
import { canonicalJson } from "../values/fingerprint.ts"
import { type Issue, issueOf } from "../values/Issue.ts"
import { SchemaMessages } from "../values/schemaMessages.ts"
import { isLiteral, Text } from "../values/Text.ts"
import { Trust } from "../values/Trust.ts"
import {
  isJsonObject,
  type JsonSchema,
  placeOf,
  schemaOfType,
  schemaReader,
} from "../values/typeSchema.ts"
import type { Value } from "../values/Value.ts"
import type { Binding, PlacementRule } from "./Action.ts"
import { bindingsWithInputRenamed, bindingsWithoutInput } from "./bindings.ts"
import { InputName, type InputSpec, isRequired, type OutputSpec } from "./Specs.ts"

/** Which specs a schema is of. */
export type SpecsKind = "inputs" | "outputs"
export type SpecOf<K extends SpecsKind> = K extends "inputs" ? InputSpec : OutputSpec

const LABEL_WORD = "x-daive-title"
const HELP_WORD = "x-daive-help"
const MULTILINE_WORD = "x-daive-multiline"
const CHOICES_WORD = "x-daive-choices"
const MORE_WORD = "x-daive-more"
const TRUST_WORD = "x-daive-trust"

const COMMON_WORDS = ["title", "description", LABEL_WORD]
const OWN_WORDS: Readonly<Record<SpecsKind, ReadonlyArray<string>>> = {
  inputs: [...COMMON_WORDS, "default", HELP_WORD, MULTILINE_WORD, CHOICES_WORD, MORE_WORD],
  outputs: [...COMMON_WORDS, TRUST_WORD],
}

/** A text of a spec: a person's words under `word`, a catalog's key under Daive's own. */
const textWords = (text: Text, word: string, own: string): JsonSchema =>
  isLiteral(text) ? { [word]: text.literal } : { [own]: Schema.encodeSync(Text)(text) as Value }

const propertyOf = (spec: InputSpec | OutputSpec): JsonSchema => {
  const schema: JsonSchema = {
    ...schemaOfType(spec.type),
    ...(isLiteral(spec.label) && spec.label.literal === spec.name
      ? {}
      : textWords(spec.label, "title", LABEL_WORD)),
  }
  if ("description" in spec) {
    return {
      ...schema,
      ...(spec.description === "" ? {} : { description: spec.description }),
      ...(spec.trust === undefined ? {} : { [TRUST_WORD]: spec.trust }),
    }
  }
  return {
    ...schema,
    ...(spec.help === undefined ? {} : textWords(spec.help, "description", HELP_WORD)),
    ...(spec.default === undefined ? {} : { default: spec.default }),
    ...(spec.multiline === undefined ? {} : { [MULTILINE_WORD]: spec.multiline }),
    ...(spec.choiceLabels === undefined
      ? {}
      : { [CHOICES_WORD]: Schema.encodeSync(ChoiceLabels)(spec.choiceLabels) as Value }),
    ...(spec.more === undefined ? {} : { [MORE_WORD]: spec.more }),
  }
}

/** The JSON Schema of `specs`: an object with a property for each, in their order. */
export const schemaOfSpecs = (specs: ReadonlyArray<InputSpec | OutputSpec>): JsonSchema => ({
  type: "object",
  properties: Object.fromEntries(specs.map((spec) => [spec.name, propertyOf(spec)])),
  required: specs.filter(isRequired).map((spec) => spec.name),
})

const ChoiceLabels = Schema.Record(Schema.String, Text)

/** What a JSON Schema says of all the inputs or outputs, or its problems, each at its place. */
export type SpecsRead<K extends SpecsKind> =
  | { readonly _tag: "Specs"; readonly specs: ReadonlyArray<SpecOf<K>> }
  | { readonly _tag: "Problems"; readonly problems: ReadonlyArray<Issue> }

/**
 * The specs a JSON Schema says. `before` are the ones it was written from: a property that says
 * what one of them already said gives that very spec back, so that editing one leaves the others
 * as they were written. `$schema` at the root is let through and not kept.
 */
export const specsOfSchema = <K extends SpecsKind>(
  json: Value,
  kind: K,
  before: ReadonlyArray<SpecOf<K>> = [],
): SpecsRead<K> => {
  const reader = schemaReader()
  const { tell } = reader
  if (!isJsonObject(json) || json.type !== "object") {
    return { _tag: "Problems", problems: [issueOf(SchemaMessages.text("root"))] }
  }
  const known = ["$schema", "type", "properties", "required", "additionalProperties"]
  for (const word of Object.keys(json)) {
    if (!known.includes(word)) tell(issueOf(SchemaMessages.text("keyword", { word }), word))
  }
  const extra = json.additionalProperties
  if (extra !== undefined && extra !== true) {
    tell(issueOf(SchemaMessages.text("closed"), "additionalProperties"))
  }
  const properties = json.properties ?? {}
  if (!isJsonObject(properties)) {
    tell(issueOf(SchemaMessages.text("properties"), "properties"))
    return { _tag: "Problems", problems: reader.problems }
  }
  const required = reader.required(json, Object.keys(properties), "")

  const read = <A>(
    schema: Schema.Codec<A>,
    said: JsonSchema,
    word: string,
    at: string,
  ): A | undefined => {
    const value = said[word]
    if (value === undefined) return undefined
    if (Schema.is(schema)(value)) return value
    const problem = word.startsWith("x-daive-") ? "extension" : "text"
    tell(issueOf(SchemaMessages.text(problem, { word }), placeOf(at, word)))
    return undefined
  }

  const specs: Array<InputSpec | OutputSpec> = []
  for (const [name, said] of Object.entries(properties)) {
    const at = `properties.${name}`
    if (!Schema.is(InputName)(name)) {
      tell(issueOf(SchemaMessages.text("inputName"), at))
    }
    const type = reader.type(said, at, OWN_WORDS[kind])
    if (!isJsonObject(said)) continue
    const title = read(Schema.String, said, "title", at)
    const label = read(Text, said, LABEL_WORD, at) ?? { literal: title ?? name }
    const description = read(Schema.String, said, "description", at)
    const optional = required.includes(name) ? {} : { required: false }
    if (kind === "outputs") {
      const trust = read(Trust, said, TRUST_WORD, at)
      if (type === null) continue
      specs.push({
        name,
        type,
        label,
        description: description ?? "",
        ...optional,
        ...(trust === undefined ? {} : { trust }),
      })
      continue
    }
    const help =
      read(Text, said, HELP_WORD, at) ??
      (description === undefined ? undefined : { literal: description })
    const multiline = read(Schema.Boolean, said, MULTILINE_WORD, at)
    const choiceLabels = read(ChoiceLabels, said, CHOICES_WORD, at)
    const more = read(Schema.Literal(true), said, MORE_WORD, at)
    if (type === null) continue
    specs.push({
      name,
      type,
      label,
      ...(help === undefined ? {} : { help }),
      ...optional,
      ...(said.default === undefined ? {} : { default: said.default }),
      ...(multiline === undefined ? {} : { multiline }),
      ...(choiceLabels === undefined ? {} : { choiceLabels }),
      ...(more === undefined ? {} : { more }),
    })
  }
  if (reader.problems.length > 0) return { _tag: "Problems", problems: reader.problems }
  const kept = specs.map((spec) => {
    const was = before.find((one) => one.name === spec.name)
    return was !== undefined && sameSpec(was, spec) ? was : spec
  })
  return { _tag: "Specs", specs: kept as ReadonlyArray<SpecOf<K>> }
}

const sameSpec = (a: InputSpec | OutputSpec, b: InputSpec | OutputSpec): boolean =>
  isRequired(a) === isRequired(b) &&
  // As written: the fields of an object in another order are a change of it.
  JSON.stringify(propertyOf(a)) === JSON.stringify(propertyOf(b))

/** What became of the names of a list of specs: what follows them (bindings, references) follows. */
export interface NameChanges {
  readonly renamed: ReadonlyArray<{ readonly from: string; readonly to: string }>
  readonly removed: ReadonlyArray<string>
}

/** A name, and all that is said under it: what tells whose name changed. */
interface Named {
  readonly name: string
  readonly said: string
}

const changesOf = (before: ReadonlyArray<Named>, next: ReadonlyArray<Named>): NameChanges => {
  const without = (all: ReadonlyArray<Named>, others: ReadonlyArray<Named>) =>
    all.filter((one) => !others.some((other) => other.name === one.name))
  const gone = without(before, next)
  const fresh = without(next, before)
  const renamed = gone.flatMap(({ name, said }) => {
    const [to, ...others] = fresh.filter((one) => one.said === said)
    const alone = gone.filter((one) => one.said === said).length === 1
    return to === undefined || others.length > 0 || !alone ? [] : [{ from: name, to: to.name }]
  })
  return {
    renamed,
    removed: gone
      .map((one) => one.name)
      .filter((name) => !renamed.some((change) => change.from === name)),
  }
}

/**
 * The names that changed from `before` to `next`: one gone is renamed when exactly one new spec
 * says what it said, and no other gone did. Any doubt, and it is removed: what followed it never
 * goes to another.
 */
export const nameChanges = (
  before: ReadonlyArray<InputSpec | OutputSpec>,
  next: ReadonlyArray<InputSpec | OutputSpec>,
): NameChanges => {
  const named = (specs: ReadonlyArray<InputSpec | OutputSpec>) =>
    specs.map((spec) => ({ name: spec.name, said: canonicalJson(propertyOf(spec)) }))
  return changesOf(named(before), named(next))
}

/** The fields of `before` and `next` whose name changed in an object, by their path, outermost first. */
const renamedIn = (
  before: FieldType,
  next: FieldType,
  path: string,
): ReadonlyArray<{ readonly from: string; readonly to: string }> => {
  if (!isRecordType(before) || !isRecordType(next)) return []
  const named = (type: RecordType) =>
    Object.entries(type.record).map(([name, field]) => {
      const about = Object.hasOwn(type.about ?? {}, name) ? (type.about?.[name] ?? null) : null
      return { name, said: canonicalJson([schemaOfType(field), about]) }
    })
  const { renamed } = changesOf(named(before), named(next))
  return [
    ...renamed.map(({ from, to }) => ({ from: `${path}.${from}`, to: `${path}.${to}` })),
    ...Object.entries(before.record).flatMap(([name, type]) => {
      const now = renamed.find((one) => one.from === name)?.to ?? name
      const field = Object.hasOwn(next.record, now) ? next.record[now] : undefined
      return field === undefined ? [] : renamedIn(type, field, `${path}.${now}`)
    }),
  ]
}

/**
 * What reads a value of `before` by its path reads it in `next` at another: each path renamed
 * (`person` to `who`, then `who.city` to `who.town`), to follow one after the other.
 */
export const pathChanges = (
  before: ReadonlyArray<InputSpec | OutputSpec>,
  next: ReadonlyArray<InputSpec | OutputSpec>,
): NameChanges["renamed"] => {
  const { renamed } = nameChanges(before, next)
  return [
    ...renamed,
    ...before.flatMap((spec) => {
      const name = renamed.find((one) => one.from === spec.name)?.to ?? spec.name
      const now = next.find((one) => one.name === name)
      return now === undefined ? [] : renamedIn(spec.type, now.type, name)
    }),
  ]
}

/** `bindings` following `changes`: what filled an input renamed fills it still, one gone goes. */
export const bindingsFollowing = (
  bindings: ReadonlyArray<Binding>,
  { renamed, removed }: NameChanges,
): ReadonlyArray<Binding> =>
  removed.reduce(
    bindingsWithoutInput,
    renamed.reduce((now, { from, to }) => bindingsWithInputRenamed(now, from, to), bindings),
  )

/** `placement` following `changes`: named after an input renamed, it is named after it still. */
export const placementFollowing = <P extends PlacementRule | undefined>(
  placement: P,
  { renamed }: NameChanges,
): P => {
  if (placement?._tag !== "Isolated") return placement
  const now = (name: string) => renamed.find((one) => one.from === name)?.to ?? name
  const { name, base, when, branch } = placement
  return {
    ...placement,
    ...(name === undefined ? {} : { name: now(name) }),
    ...(base === undefined ? {} : { base: now(base) }),
    ...(when === undefined ? {} : { when: now(when) }),
    // `target` is the target's own branch, not an input's.
    ...(branch === undefined || branch === "target" ? {} : { branch: now(branch) }),
  }
}
