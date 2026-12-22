import { Schema } from "effect"
import {
  ANY_KIND,
  type FieldModel as FieldType,
  isListType,
  isRecordType,
  isRequiredField,
  isTextType,
  type ScalarType,
} from "./FieldShape.ts"
import { type Issue, issueOf } from "./Issue.ts"
import { ValueMessages } from "./messages.ts"

/** Any JSON value, always checked against a `FieldType` before use. `null` means "none / unknown". */
export const Value = Schema.Json
export type Value = typeof Value.Type

/** The value of a `{ target }` field: the label is a snapshot, for display and prompts. */
export const LabelledRef = Schema.Struct({
  kind: Schema.String,
  id: Schema.String,
  label: Schema.String,
})
export type LabelledRef = typeof LabelledRef.Type

/**
 * A file given whole (`"file"`): its name, its media type and its bytes in base64. At most
 * `FILE_LIMITS.bytes` once decoded, and a name of `FILE_LIMITS.nameChars` characters without a
 * folder.
 */
export const FileValue = Schema.Struct({
  name: Schema.String,
  mediaType: Schema.String,
  base64: Schema.String,
})
export type FileValue = typeof FileValue.Type

/** Caps of a file value: 8 MiB of bytes, a name of 200 characters. */
export const FILE_LIMITS = { bytes: 8 * 1024 * 1024, nameChars: 200 } as const

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i

/** The number of bytes a base64 text holds. */
export const base64Bytes = (base64: string): number =>
  Math.floor((base64.length * 3) / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0)

/** Whether `value` is a `FileValue`. */
export const isFileValue = (value: Value): value is FileValue =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  typeof (value as Record<string, unknown>).name === "string" &&
  typeof (value as Record<string, unknown>).mediaType === "string" &&
  typeof (value as Record<string, unknown>).base64 === "string"

/** `null` when `value` is a file within the caps, else its issue. */
const checkFile = (value: Value): Issue | null => {
  if (!isFileValue(value)) return issueOf(ValueMessages.text("notFile"))
  const name = value.name
  if (name.trim() === "" || name.length > FILE_LIMITS.nameChars || /[/\\]/.test(name)) {
    return issueOf(ValueMessages.text("fileName"))
  }
  if (!MEDIA_TYPE.test(value.mediaType)) return issueOf(ValueMessages.text("fileMediaType"))
  if (value.base64.length % 4 !== 0 || !BASE64.test(value.base64)) {
    return issueOf(ValueMessages.text("notFile"))
  }
  if (base64Bytes(value.base64) > FILE_LIMITS.bytes) {
    return issueOf(ValueMessages.text("fileTooLarge", { max: FILE_LIMITS.bytes }))
  }
  return null
}

/** Caps: a text value of 100 000 characters, a list of 200 items, 256 KiB of JSON for all of a run's inputs. */
export const VALUE_LIMITS = { text: 100_000, list: 200, runInputsBytes: 262_144 } as const

const DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/

/** Git's rules for a branch name (`git check-ref-format --branch`), the ones a person can break. */
const isBranchName = (name: string): boolean =>
  name !== "" &&
  name !== "@" &&
  !name.startsWith("-") &&
  !name.startsWith("/") &&
  !name.endsWith("/") &&
  !name.endsWith(".") &&
  !name.endsWith(".lock") &&
  !name.includes("..") &&
  !name.includes("//") &&
  !name.includes("@{") &&
  !name.split("/").some((part) => part.startsWith(".")) &&
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what git refuses
  !/[\s~^:?*[\\\u0000-\u001f\u007f]/.test(name)

const isHttpUrl = (text: string): boolean => {
  try {
    const url = new URL(text)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

/** Whether `value` is a `LabelledRef`. */
export const isLabelledRef = (value: Value): value is LabelledRef =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  typeof (value as Record<string, unknown>).kind === "string" &&
  typeof (value as Record<string, unknown>).id === "string" &&
  typeof (value as Record<string, unknown>).label === "string"

/**
 * Whether `value` reads as a target: its `type` decides when it is known (an object that happens to
 * have a kind, an id and a label is an object), else its shape does, those three fields and no other.
 */
export const readsAsTarget = (value: Value, type?: FieldType): value is LabelledRef =>
  isLabelledRef(value) &&
  (type === undefined ? Object.keys(value).length === 3 : !isRecordType(type))

const readsAsFile = (value: Value, type?: FieldType): value is FileValue =>
  isFileValue(value) && (type === undefined ? Object.keys(value).length === 3 : !isRecordType(type))

const checkScalar = (type: ScalarType, value: Value): Issue | null => {
  if (isTextType(type)) {
    if (typeof value !== "string") return issueOf(ValueMessages.text("notText"))
    if (value.length > VALUE_LIMITS.text) {
      return issueOf(ValueMessages.text("tooLong", { max: VALUE_LIMITS.text }))
    }
    if (type === "url" && !isHttpUrl(value)) return issueOf(ValueMessages.text("notUrl"))
    if (type === "branch" && !isBranchName(value)) return issueOf(ValueMessages.text("notBranch"))
    return null
  }
  if (type === "number") {
    return typeof value === "number" && Number.isFinite(value)
      ? null
      : issueOf(ValueMessages.text("notNumber"))
  }
  if (type === "integer") {
    return Number.isSafeInteger(value) ? null : issueOf(ValueMessages.text("notInteger"))
  }
  if (type === "boolean") {
    return typeof value === "boolean" ? null : issueOf(ValueMessages.text("notBoolean"))
  }
  if (type === "file") return checkFile(value)
  if (type === "date") {
    return typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(value))
      ? null
      : issueOf(ValueMessages.text("notDate"))
  }
  if (type === "datetime") {
    return typeof value === "string" &&
      value.includes("T") &&
      DATE.test(value) &&
      !Number.isNaN(Date.parse(value))
      ? null
      : issueOf(ValueMessages.text("notDatetime"))
  }
  if ("choice" in type) {
    return typeof value === "string" && type.choice.includes(value)
      ? null
      : issueOf(ValueMessages.text("notChoice", { values: type.choice.join(", ") }))
  }
  const fits = isLabelledRef(value) && (type.target === ANY_KIND || value.kind === type.target)
  if (fits) return null
  return type.target === ANY_KIND
    ? issueOf(ValueMessages.text("notAnyTarget"))
    : issueOf(ValueMessages.text("notTarget", { kind: type.target }))
}

/** Whether `value` is a JSON object (not an array, not `null`). */
const isObject = (value: Value): value is { readonly [key: string]: Value } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** At most this many problems are told of one value: past it, more would not help. */
const MAX_ISSUES = 50

/** The problems of what is in a value, their places under `name`. */
const under = (name: string, issues: ReadonlyArray<Issue>): ReadonlyArray<Issue> =>
  issues.map((issue) => ({ ...issue, at: issue.at === undefined ? name : `${name}.${issue.at}` }))

/**
 * Every problem of `value` against `type` (`core.value.*`), at most 50, each `at` its place in the
 * value (`findings.0.line`; none for the value itself). `null` values are never checked: "none" is
 * decided by `required`. Rules: text types are strings under the cap; `url` parses with http(s);
 * `branch` follows git's ref-name rules (no space, `..`, `~^:?*[\`, no leading `-`, no trailing `/`
 * or `.lock`); `number` is finite, `integer` whole; `date` parses as ISO-8601, `datetime` with a
 * time; `choice` is one of its values; `target` is a `LabelledRef` of that kind (`*`: any); `list`
 * is an array under the cap, each item checked, none of them `null`; `record` is an object whose
 * required fields hold a value and whose fields fit their types; fields it does not name are let
 * through.
 */
export const valueIssues = (type: FieldType, value: Value): ReadonlyArray<Issue> => {
  if (value === null) return []
  const issues: Array<Issue> = []
  if (isListType(type)) {
    if (!Array.isArray(value)) return [issueOf(ValueMessages.text("notList"))]
    if (value.length > VALUE_LIMITS.list) {
      return [issueOf(ValueMessages.text("tooMany", { max: VALUE_LIMITS.list }))]
    }
    for (const [index, item] of value.entries()) {
      issues.push(...under(String(index), itemIssues(type.list, item)))
      if (issues.length >= MAX_ISSUES) break
    }
  } else if (isRecordType(type)) {
    if (!isObject(value)) return [issueOf(ValueMessages.text("notRecord"))]
    for (const [name, field] of Object.entries(type.record)) {
      const held = Object.hasOwn(value, name) ? (value[name] ?? null) : null
      if (held !== null) issues.push(...under(name, valueIssues(field, held)))
      else if (isRequiredField(type, name)) {
        issues.push(issueOf(ValueMessages.text("fieldMissing", { name }), name))
      }
      if (issues.length >= MAX_ISSUES) break
    }
  } else {
    const found = checkScalar(type, value)
    if (found !== null) issues.push(found)
  }
  return issues.slice(0, MAX_ISSUES)
}

/** The problems of an item of a list, which always holds a value. */
const itemIssues = (type: FieldType, item: Value): ReadonlyArray<Issue> => {
  if (item !== null) return valueIssues(type, item)
  if (isRecordType(type)) return [issueOf(ValueMessages.text("notRecord"))]
  if (isListType(type)) return [issueOf(ValueMessages.text("notList"))]
  const found = checkScalar(type, item)
  return found === null ? [] : [found]
}

/** `null` when `value` fits `type`, else its first problem (`valueIssues`). */
export const checkValue = (type: FieldType, value: Value): Issue | null =>
  valueIssues(type, value)[0] ?? null

/**
 * How a value reads in a prompt or a log: strings as is, lists one `- item` per line, targets by
 * label, objects whole as JSON. Give its `type` where it is known: it says which is which.
 */
export const textOf = (value: Value, type?: FieldType): string => {
  if (value === null) return ""
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) {
    const item = type !== undefined && isListType(type) ? type.list : undefined
    return value.map((one) => `- ${textOf(one, item)}`).join("\n")
  }
  if (readsAsTarget(value, type)) return value.label
  if (readsAsFile(value, type)) return value.name
  return JSON.stringify(value)
}

/** How a value reaches a script's environment: strings as is, numbers and booleans as text, `null` unset, others JSON. */
export const envValueOf = (value: Value): string | null => {
  if (value === null) return null
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return JSON.stringify(value)
}

/** What `coerceOutput` makes of a line's text. */
export type Coerced =
  | { readonly _tag: "Value"; readonly value: Value }
  | { readonly _tag: "Unparsed"; readonly text: string }
  | { readonly _tag: "Invalid"; readonly issue: Issue }

const checked = (type: FieldType, value: Value): Coerced => {
  const found = checkValue(type, value)
  return found === null ? { _tag: "Value", value } : { _tag: "Invalid", issue: found }
}

const isTargetType = (type: FieldType): boolean => {
  const one = isListType(type) ? type.list : type
  return typeof one === "object" && "target" in one
}

/**
 * A `name=value` output line's text, as a value of `type`: numbers parsed, booleans from
 * `true`/`false`/`1`/`0`, lists from a JSON array, records from a JSON object. `{ target }` types are not decided here:
 * `Unparsed` is handed to the server, which asks the kind's `parse`.
 */
export const coerceOutput = (type: FieldType, text: string): Coerced => {
  if (isTargetType(type)) return { _tag: "Unparsed", text: text.trim() }
  if (isRecordType(type)) {
    try {
      const parsed: unknown = JSON.parse(text)
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? checked(type, parsed as Value)
        : { _tag: "Invalid", issue: issueOf(ValueMessages.text("notRecord")) }
    } catch {
      return { _tag: "Invalid", issue: issueOf(ValueMessages.text("notRecord")) }
    }
  }
  if (isListType(type)) {
    try {
      const parsed: unknown = JSON.parse(text)
      return Array.isArray(parsed)
        ? checked(type, parsed as Value)
        : { _tag: "Invalid", issue: issueOf(ValueMessages.text("notList")) }
    } catch {
      return { _tag: "Invalid", issue: issueOf(ValueMessages.text("notList")) }
    }
  }
  if (type === "number" || type === "integer") {
    const trimmed = text.trim()
    const value = Number(trimmed)
    return trimmed !== "" && Number.isFinite(value)
      ? checked(type, value)
      : { _tag: "Invalid", issue: issueOf(ValueMessages.text("notNumber")) }
  }
  if (type === "boolean") {
    const word = text.trim().toLowerCase()
    if (word === "true" || word === "1") return { _tag: "Value", value: true }
    if (word === "false" || word === "0") return { _tag: "Value", value: false }
    return { _tag: "Invalid", issue: issueOf(ValueMessages.text("notBoolean")) }
  }
  return checked(type, text)
}
