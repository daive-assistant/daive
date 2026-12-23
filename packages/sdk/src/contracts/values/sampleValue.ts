import { ANY_KIND, type FieldModel as FieldType, isListType, isRecordType } from "./FieldShape.ts"
import type { Value } from "./Value.ts"

const SAMPLES = {
  text: "A few lines of text.",
  markdown: "Some **Markdown**.",
  url: "https://example.com",
  branch: "feature/login",
  path: "src/index.ts",
  number: 1.5,
  integer: 3,
  boolean: true,
  date: "2026-12-13",
  datetime: "2026-12-13T10:42:00Z",
  file: null,
} as const satisfies Readonly<Record<string, Value>>

/** A value of `type` that checks (`valueIssues`), every field filled; `name` is what a text says. */
export const sampleValueOf = (type: FieldType, name = "text"): Value => {
  if (isListType(type)) {
    const item = sampleValueOf(type.list, name)
    // An item always holds a value: a list of what has no sample is empty.
    return item === null ? [] : [item]
  }
  if (isRecordType(type)) {
    return Object.fromEntries(
      Object.entries(type.record).map(([field, one]) => [field, sampleValueOf(one, field)]),
    )
  }
  if (typeof type === "object") {
    if ("choice" in type) return type.choice[0] ?? null
    return { kind: type.target === ANY_KIND ? "workspace" : type.target, id: "42", label: name }
  }
  return type === "string" ? name : SAMPLES[type]
}
