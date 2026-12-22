import {
  type DrawnOutput,
  type FieldType,
  isListType,
  isRecordType,
  type OutputSpec,
  readsAsTarget,
  TEXT_OUTPUT,
  textOf,
  type Value,
} from "../contracts/index.ts"

/** The text of a `text` form's output, `null` when it gave none. */
export const textOutputOf = (outputs: Readonly<Record<string, Value>>): string | null => {
  const text = outputs[TEXT_OUTPUT]
  return typeof text === "string" ? text : null
}

/** The type of the items of a list, when it is known. */
export const itemTypeOf = (type: FieldType | undefined): FieldType | undefined =>
  type !== undefined && isListType(type) ? type.list : undefined

/** The type of the field `name` of an object, when it is known. */
export const fieldTypeOf = (type: FieldType | undefined, name: string): FieldType | undefined =>
  type !== undefined && isRecordType(type) && Object.hasOwn(type.record, name)
    ? type.record[name]
    : undefined

/** Whether `value`, of `type` when it is known, is a list of objects: what a table shows, a column per key. */
export const isRecordList = (
  value: Value | undefined,
  type?: FieldType,
): value is ReadonlyArray<Readonly<Record<string, Value>>> =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      !Array.isArray(item) &&
      !readsAsTarget(item, itemTypeOf(type)),
  )

/** The columns of a list of objects: every key, in the order they first appear. */
export const columnsOf = (
  rows: ReadonlyArray<Readonly<Record<string, Value>>>,
): ReadonlyArray<string> => [...new Set(rows.flatMap((row) => Object.keys(row)))]

/** A value in one cell of a Markdown table: on one line, its `|` escaped. */
const cellOf = (value: Value | undefined, type: FieldType | undefined): string =>
  (value === undefined || value === null ? "" : textOf(value, type))
    .replaceAll("\n", " ")
    .replaceAll("|", "\\|")

/**
 * A value as Markdown, under its heading: text as is, a list one `- item` per line, a list of
 * objects as a table, a target by its label, another object as a JSON block, nothing as `—`.
 */
export const markdownOfValue = (value: Value | undefined, type?: FieldType): string => {
  if (value === undefined || value === null || value === "") return "—"
  if (isRecordList(value, type)) {
    const columns = columnsOf(value)
    const row = itemTypeOf(type)
    return [
      `| ${columns.join(" | ")} |`,
      `| ${columns.map(() => "---").join(" | ")} |`,
      ...value.map(
        (one) =>
          `| ${columns.map((column) => cellOf(one[column], fieldTypeOf(row, column))).join(" | ")} |`,
      ),
    ].join("\n")
  }
  if (Array.isArray(value) || typeof value !== "object" || readsAsTarget(value, type)) {
    return textOf(value, type)
  }
  return `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``
}

/**
 * An output as Markdown, what a copy and the `.md` export give: the text of a text form, else
 * each field under its label as a heading, in the order of its specs.
 */
export const markdownOfOutput = (
  drawn: DrawnOutput,
  outputs: Readonly<Record<string, Value>>,
  labelOf: (spec: OutputSpec) => string,
): string => {
  if (drawn.form.form === "text") return textOutputOf(outputs) ?? ""
  return drawn.specs
    .map((spec) => `## ${labelOf(spec)}\n\n${markdownOfValue(outputs[spec.name], spec.type)}`)
    .join("\n\n")
}

/** An output as JSON, what the `.json` export gives: its fields in the order of its specs. */
export const jsonOfOutput = (
  drawn: DrawnOutput,
  outputs: Readonly<Record<string, Value>>,
): string =>
  JSON.stringify(
    Object.fromEntries(drawn.specs.map((spec) => [spec.name, outputs[spec.name] ?? null])),
    null,
    2,
  )

/**
 * The name of an output's export: what ran and the day it ended, `daily-report-2026-12-13.md`.
 * Only letters, digits, `-` and `_`.
 */
export const outputFileNameOf = (
  run: { readonly subject: { readonly name: string }; readonly endedAt: number | null },
  extension: "json" | "md" | "html",
): string => {
  const name =
    run.subject.name
      .toLowerCase()
      .normalize("NFD")
      .replaceAll(/[̀-ͯ]/g, "")
      .replaceAll(/[^a-z0-9_-]+/g, "-")
      .replaceAll(/^-+|-+$/g, "") || "output"
  const day = run.endedAt === null ? null : new Date(run.endedAt).toISOString().slice(0, 10)
  return `${day === null ? name : `${name}-${day}`}.${extension}`
}

/** What an output's preview shows: a sample value of each field, by its type. */
export const sampleOutputsOf = (
  specs: ReadonlyArray<OutputSpec>,
  labelOf: (spec: OutputSpec) => string,
): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    specs.map((spec): readonly [string, Value] => {
      const label = labelOf(spec)
      const { type } = spec
      if (type === "number") return [spec.name, 3]
      if (type === "boolean") return [spec.name, true]
      if (type === "date") return [spec.name, "2026-12-13"]
      if (type === "url") return [spec.name, "https://example.com"]
      if (type === "markdown" || type === "text") return [spec.name, `**${label}**: …`]
      if (typeof type === "object" && "list" in type) {
        const item = type.list
        if (typeof item === "object" && "record" in item) {
          const row = Object.fromEntries(Object.keys(item.record).map((key) => [key, "…"]))
          return [spec.name, [row, row]]
        }
        return [spec.name, [`${label} 1`, `${label} 2`]]
      }
      if (typeof type === "object" && "choice" in type) return [spec.name, type.choice[0] ?? ""]
      if (typeof type === "object" && "record" in type) {
        return [spec.name, Object.fromEntries(Object.keys(type.record).map((key) => [key, "…"]))]
      }
      return [spec.name, label]
    }),
  )
