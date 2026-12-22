import {
  Document,
  isMap,
  isScalar,
  isSeq,
  type Node,
  Pair,
  type ParsedNode,
  parseDocument,
  Scalar,
  stringify,
  YAMLMap,
  YAMLSeq,
} from "yaml"
import { splitRules, splitWords } from "../../shared/rules.ts"
import {
  FIELD_KEYS,
  type FieldName,
  type FrontmatterState,
  NO_FIELDS,
  type SkillFields,
  type UnknownField,
} from "../../shared/skill.ts"

/**
 * A `SKILL.md`, read and written as Claude Code reads it: the frontmatter is
 * the YAML between a first line `---` and the next `---` line; the rest is the body. Writing goes
 * through the `yaml` package's `Document`, so that comments, the order of keys, unknown keys and
 * the style of each list survive an edit. Pure.
 */

/** The parts of a skill's file. */
export interface SkillFileParts {
  /** The YAML between the markers, `null` without a frontmatter. */
  readonly yaml: string | null
  readonly body: string
}

const OPENING = /^---[ \t]*\r?\n/
const CLOSING = /^---[ \t]*(?:\r?\n|$)/m

/** The frontmatter and the body of `text`, a BOM left out. */
export const splitSkillFile = (text: string): SkillFileParts => {
  const content = text.replace(/^\ufeff/, "")
  const opening = OPENING.exec(content)
  if (opening === null) return { yaml: null, body: content }
  const rest = content.slice(opening[0].length)
  const closing = CLOSING.exec(rest)
  if (closing === null) return { yaml: null, body: content }
  return { yaml: rest.slice(0, closing.index), body: rest.slice(closing.index + closing[0].length) }
}

/**
 * `description: Do this: then that` is not valid YAML: the single-line plain values that hold
 * `: ` are quoted, to fill the form from what was meant.
 */
export const quotePlainValues = (yaml: string): string =>
  yaml.replace(
    /^([A-Za-z][\w-]*):[ \t]+([^\s"'>|[{&*!%@`#].*?: .*?)[ \t]*$/gm,
    (_, key: string, value: string) => `${key}: ${JSON.stringify(value)}`,
  )

/** What reading a frontmatter gives. */
export interface ReadSkill {
  readonly state: FrontmatterState
  readonly yamlError: string | null
  /** The fields that decoded, each as Claude Code reads it. */
  readonly fields: SkillFields
  /** The keys whose value is not of their field's type. */
  readonly wrongTypes: ReadonlyArray<string>
  readonly unknown: ReadonlyArray<UnknownField>
  readonly body: string
}

const BOOLEANS: Readonly<Record<string, boolean>> = {
  true: true,
  false: false,
  yes: true,
  no: false,
  on: true,
  off: false,
  "1": true,
  "0": false,
}

type Read<A> = { readonly ok: true; readonly value: A } | { readonly ok: false }
const ok = <A>(value: A): Read<A> => ({ ok: true, value })
const wrong: Read<never> = { ok: false }

const asString = (value: unknown): Read<string> =>
  typeof value === "string"
    ? ok(value)
    : typeof value === "number" || typeof value === "boolean"
      ? ok(String(value))
      : wrong

const asBoolean = (value: unknown): Read<boolean> => {
  if (typeof value === "boolean") return ok(value)
  const known = BOOLEANS[String(value).trim().toLowerCase()]
  return known === undefined ? wrong : ok(known)
}

const asList =
  (split: (text: string) => ReadonlyArray<string>) =>
  (value: unknown): Read<ReadonlyArray<string>> => {
    if (typeof value === "string") return ok(split(value))
    if (
      Array.isArray(value) &&
      value.every((one) => typeof one === "string" || typeof one === "number")
    ) {
      return ok(value.map(String))
    }
    return wrong
  }

/** `[issue-number]` unquoted is a YAML list: read back the way its author wrote it. */
const asHint = (value: unknown): Read<string> =>
  Array.isArray(value) ? ok(`[${value.map(String).join(", ")}]`) : asString(value)

const asMetadata = (
  value: unknown,
): Read<ReadonlyArray<{ readonly key: string; readonly value: string }>> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return wrong
  return ok(
    Object.entries(value).map(([key, one]) => ({
      key,
      value: typeof one === "string" ? one : JSON.stringify(one),
    })),
  )
}

/** How each field's value is read from the JS the YAML gives. */
const READERS: {
  readonly [K in FieldName]: (value: unknown, node: unknown) => Read<SkillFields[K]>
} = {
  name: asString,
  description: asString,
  whenToUse: asString,
  argumentHint: asHint,
  arguments: asList(splitWords),
  disableModelInvocation: asBoolean,
  userInvocable: asBoolean,
  allowedTools: asList(splitRules),
  disallowedTools: asList(splitRules),
  model: asString,
  effort: asString,
  context: asString,
  agent: asString,
  background: asBoolean,
  hooks: (value, node) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? ok(stringify(node, { lineWidth: 0 }).trimEnd())
      : wrong,
  paths: asList(splitWords),
  shell: asString,
  metadata: asMetadata,
  license: asString,
  compatibility: asString,
}

const KEY_OF_FIELD = Object.entries(FIELD_KEYS) as ReadonlyArray<readonly [FieldName, string]>
const FIELD_OF_KEY: ReadonlyMap<string, FieldName> = new Map(
  KEY_OF_FIELD.map(([field, key]) => [key, field]),
)

/** The fields of a parsed frontmatter, and its unknown keys. */
const fieldsOf = (document: Document.Parsed) => {
  const fields: Record<string, unknown> = { ...NO_FIELDS }
  const wrongTypes: Array<string> = []
  const unknown: Array<UnknownField> = []
  const contents = document.contents
  if (contents === null) return { fields: fields as SkillFields, wrongTypes, unknown }
  if (!isMap(contents)) return { fields: fields as SkillFields, wrongTypes: ["(root)"], unknown }
  for (const pair of contents.items) {
    const key = isScalar(pair.key) ? String(pair.key.value) : String(pair.key)
    const field = FIELD_OF_KEY.get(key)
    const node = pair.value
    const value = isScalar(node) || isMap(node) || isSeq(node) ? node.toJSON() : node
    if (field === undefined) {
      unknown.push({ key, yaml: stringify({ [key]: value }, { lineWidth: 0 }).trimEnd() })
      continue
    }
    if (value === null || value === undefined) continue
    const read = READERS[field](value, node)
    if (read.ok) fields[field] = read.value
    else wrongTypes.push(key)
  }
  return { fields: fields as SkillFields, wrongTypes, unknown }
}

const errorOf = (document: Document.Parsed): string | null =>
  document.errors.length === 0
    ? null
    : ((document.errors[0]?.message ?? "YAML").split("\n")[0] ?? "YAML").replace(/:\s*$/, "")

/** Reads a whole `SKILL.md`. */
export const readSkill = (text: string): ReadSkill => {
  const { yaml, body } = splitSkillFile(text)
  if (yaml === null) {
    return { state: "none", yamlError: null, fields: NO_FIELDS, wrongTypes: [], unknown: [], body }
  }
  const parsed = parseDocument(yaml)
  const error = errorOf(parsed)
  if (error === null) return { state: "ok", yamlError: null, ...fieldsOf(parsed), body }
  const retried = parseDocument(quotePlainValues(yaml))
  if (errorOf(retried) === null) {
    return { state: "retried", yamlError: error, ...fieldsOf(retried), body }
  }
  return {
    state: "invalid",
    yamlError: error,
    fields: NO_FIELDS,
    wrongTypes: [],
    unknown: [],
    body,
  }
}

/**
 * The fields as Claude Code applies them: none when the YAML or a field's type is wrong (it then
 * loads the skill with empty metadata); `description` falls back to the first non-empty line of
 * the body.
 */
export const effectiveFields = (read: ReadSkill): SkillFields => {
  const base = read.state === "ok" && read.wrongTypes.length === 0 ? read.fields : NO_FIELDS
  if (base.description !== null) return base
  const first = read.body.split("\n").find((line) => line.trim() !== "")
  return { ...base, description: first === undefined ? null : first.trim() }
}

/** The default of a field: written only when the file had it already. */
const DEFAULTS: Partial<Record<FieldName, unknown>> = {
  disableModelInvocation: false,
  userInvocable: true,
  background: true,
}

const LIST_FIELDS: ReadonlyArray<FieldName> = [
  "arguments",
  "allowedTools",
  "disallowedTools",
  "paths",
]

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The YAML node of a field's value, in the style the file had for it. */
const nodeOf = (
  document: Document,
  field: FieldName,
  value: NonNullable<SkillFields[FieldName]>,
  before: unknown,
): unknown => {
  if (LIST_FIELDS.includes(field)) {
    const items = value as ReadonlyArray<string>
    // A list the author wrote as one string stays one string, as long as it can.
    if (
      isScalar(before) &&
      typeof before.value === "string" &&
      items.every(
        (item) => !/[\s,]/.test(item) || field === "allowedTools" || field === "disallowedTools",
      )
    ) {
      return items.join(" ")
    }
    const seq = new YAMLSeq()
    for (const item of items) seq.add(document.createNode(item))
    if (isSeq(before)) seq.flow = before.flow ?? false
    return seq
  }
  if (field === "metadata") {
    const map = new YAMLMap()
    for (const entry of value as ReadonlyArray<{ key: string; value: string }>) {
      map.add(new Pair(document.createNode(entry.key), document.createNode(entry.value)))
    }
    return map
  }
  if (field === "hooks") {
    const parsed = parseDocument(value as string)
    return parsed.contents ?? new YAMLMap()
  }
  if (field === "argumentHint") {
    // A hint that YAML would read as a list or a map is quoted.
    const scalar = new Scalar(value)
    if (/^[[{]/.test(value as string)) scalar.type = Scalar.QUOTE_DOUBLE
    return scalar
  }
  if (typeof value === "string" && value.includes("\n")) {
    const scalar = new Scalar(value)
    scalar.type = Scalar.BLOCK_LITERAL
    return scalar
  }
  return value
}

/** Whether `hooks` is YAML that `writeSkill` can put in the file: a map. */
export const hooksError = (yaml: string): string | null => {
  const parsed = parseDocument(yaml)
  const error = errorOf(parsed)
  if (error !== null) return error
  return parsed.contents === null || isMap(parsed.contents) ? null : "not a map"
}

const OPTIONS = { lineWidth: 0, flowCollectionPadding: false } as const

/** A frontmatter and a body put together, the markers on lines of their own. */
const assemble = (yaml: string, body: string): string =>
  `---\n${yaml === "" || yaml.endsWith("\n") ? yaml : `${yaml}\n`}---\n${body}`

/**
 * The text of a `SKILL.md` that sets `fields` and holds `body`, written over `original` (the file
 * as it is, `null` for a new skill): what it held that the form does not show stays as it was.
 * A field at its default is left out unless the file had it; a field set to `null` leaves the file.
 * When the fields did not change, the frontmatter is the original's, byte for byte.
 */
export const writeSkill = (original: string | null, fields: SkillFields, body: string): string => {
  const parts = original === null ? null : splitSkillFile(original)
  const parsed = parts?.yaml == null ? null : parseDocument(parts.yaml)
  const usable =
    parsed !== null &&
    errorOf(parsed) === null &&
    (parsed.contents === null || isMap(parsed.contents))
  if (usable && parts !== null && parts.yaml !== null) {
    const before = fieldsOf(parsed)
    const unchanged = KEY_OF_FIELD.every(
      ([field]) =>
        sameValue(fields[field], before.fields[field]) ||
        before.wrongTypes.includes(FIELD_KEYS[field]),
    )
    if (unchanged) return assemble(parts.yaml, body)
  }
  const document: Document = usable && parsed !== null ? parsed : new Document(new YAMLMap())
  if (document.contents === null) document.contents = new YAMLMap() as unknown as ParsedNode
  const map = document.contents as unknown as YAMLMap<unknown, unknown>
  for (const [field, key] of KEY_OF_FIELD) {
    const value = fields[field]
    const had = map.has(key)
    if (value === null) {
      if (had) map.delete(key)
      continue
    }
    const before = had ? map.get(key, true) : undefined
    if (!had && field in DEFAULTS && sameValue(value, DEFAULTS[field])) continue
    if (
      had &&
      isScalar(before) &&
      !LIST_FIELDS.includes(field) &&
      field !== "hooks" &&
      field !== "metadata"
    ) {
      const scalarBefore = before as Scalar
      if (
        sameValue(scalarBefore.toJSON(), value) ||
        (field === "argumentHint" && sameValue(asHint(scalarBefore.toJSON()), ok(value)))
      )
        continue
      if (
        typeof value === "string" &&
        value.includes("\n") &&
        scalarBefore.type !== Scalar.BLOCK_LITERAL &&
        scalarBefore.type !== Scalar.BLOCK_FOLDED
      ) {
        scalarBefore.type = Scalar.BLOCK_LITERAL
      }
      scalarBefore.value = value
      continue
    }
    if (had && sameValue(fieldsOfValue(field, before), value)) continue
    const node = nodeOf(document, field, value as NonNullable<SkillFields[FieldName]>, before)
    map.set(key, node as Node)
  }
  const yaml = map.items.length === 0 ? "" : document.toString(OPTIONS)
  return assemble(yaml, body)
}

/** What a field reads from a node already in the file. */
const fieldsOfValue = (field: FieldName, node: unknown): unknown => {
  const value = isScalar(node) || isMap(node) || isSeq(node) ? node.toJSON() : node
  if (value === null || value === undefined) return null
  const read = READERS[field](value, node)
  return read.ok ? read.value : undefined
}

/** A raw text saved as it is, with a final line break. */
export const rawText = (text: string): string => (text.endsWith("\n") ? text : `${text}\n`)
