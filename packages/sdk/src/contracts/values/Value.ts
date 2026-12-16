import { Schema } from "effect"
import {
  ANY_KIND,
  type FieldType,
  isListType,
  isRecordType,
  isRequiredField,
  isTextType,
  type RecordType,
  type ScalarType,
} from "./FieldType.ts"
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
  if (type === "boolean") {
    return typeof value === "boolean" ? null : issueOf(ValueMessages.text("notBoolean"))
  }
  if (type === "file") return checkFile(value)
  if (type === "date") {
    return typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(value))
      ? null
      : issueOf(ValueMessages.text("notDate"))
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

/** A list's items, each by `check`: an array under the cap; an item's issue is at its index. */
const checkItems = (value: Value, check: (item: Value) => Issue | null): Issue | null => {
  if (!Array.isArray(value)) return issueOf(ValueMessages.text("notList"))
  if (value.length > VALUE_LIMITS.list) {
    return issueOf(ValueMessages.text("tooMany", { max: VALUE_LIMITS.list }))
  }
  for (const [index, item] of value.entries()) {
    const found = check(item)
    if (found !== null) {
      return { ...found, at: found.at === undefined ? String(index) : `${index}.${found.at}` }
    }
  }
  return null
}

/** Whether `value` is a JSON object (not an array, not `null`). */
const isObject = (value: Value): value is { readonly [key: string]: Value } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** A record: an object whose named fields fit their types, the required ones not empty. */
const checkRecord = (type: RecordType, value: Value): Issue | null => {
  if (!isObject(value)) return issueOf(ValueMessages.text("notRecord"))
  for (const [name, field] of Object.entries(type.record)) {
    const held = value[name] ?? null
    if (held === null) {
      if (isRequiredField(type, name)) {
        return issueOf(ValueMessages.text("fieldMissing", { name }), name)
      }
      continue
    }
    const found = isListType(field)
      ? checkItems(held, (item) => checkScalar(field.list, item))
      : checkScalar(field, held)
    if (found !== null) {
      return { ...found, at: found.at === undefined ? name : `${name}.${found.at}` }
    }
  }
  return null
}

/**
 * `null` when `value` fits `type`, else the issue (`core.value.*`). `null` values are never
 * checked: "none" is decided by `required`. Rules: text types are strings under the cap; `url`
 * parses with http(s); `branch` follows git's ref-name rules (no space, `..`, `~^:?*[\`, no leading
 * `-`, no trailing `/` or `.lock`); `number` is finite; `date` parses as ISO-8601; `choice` is one
 * of its values; `target` is a `LabelledRef` of that kind (`*`: any); `list` is an array under the
 * cap, each item checked (its issue's `at` is the item's index); `record` is an object whose
 * required fields hold a value and whose fields fit their types (its issue's `at` is the field's
 * name, `<index>.<field>` in a list of records); fields it does not name are let through.
 */
export const checkValue = (type: FieldType, value: Value): Issue | null => {
  if (value === null) return null
  if (isRecordType(type)) return checkRecord(type, value)
  if (!isListType(type)) return checkScalar(type, value)
  const item = type.list
  return checkItems(value, (one) =>
    isRecordType(item)
      ? one === null
        ? issueOf(ValueMessages.text("notRecord"))
        : checkRecord(item, one)
      : checkScalar(item, one),
  )
}

/** How a value reads in a prompt or a log: strings as is, lists one `- item` per line, targets by label. */
export const textOf = (value: Value): string => {
  if (value === null) return ""
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) return value.map((item) => `- ${textOf(item)}`).join("\n")
  if (isLabelledRef(value)) return value.label
  if (isFileValue(value)) return value.name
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
  const scalar = isListType(type) ? type.list : type
  return typeof scalar === "object" && "target" in scalar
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
  if (type === "number") {
    const trimmed = text.trim()
    const value = Number(trimmed)
    return trimmed !== "" && Number.isFinite(value)
      ? { _tag: "Value", value }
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
