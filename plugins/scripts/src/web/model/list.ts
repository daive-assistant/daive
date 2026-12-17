import type { FieldType } from "@daive/sdk/contracts"
import { foldText } from "@daive/sdk/ui"
import type { ScriptInfo } from "../../shared/script.ts"

/** What a search reads of a script: its name, title, description, inputs, outputs and kinds. */
const haystackOf = (script: ScriptInfo): string =>
  foldText(
    [
      script.name,
      script.file.title ?? "",
      script.file.description,
      ...script.file.inputs.map((input) => input.name),
      ...script.file.outputs.map((output) => output.name),
      ...script.file.bindings.map((binding) => binding.kind),
    ].join(" "),
  )

/** Whether `script` answers `query`: every word of it found, in any order. */
export const matchesQuery = (script: ScriptInfo, query: string): boolean => {
  const words = foldText(query)
    .split(/\s+/)
    .filter((word) => word !== "")
  if (words.length === 0) return true
  const haystack = haystackOf(script)
  return words.every((word) => haystack.includes(word))
}

/**
 * The kinds a script launches from only, when none is a workspace: then Launch in the list, with
 * no target, could only open a dialog that says so (`null`: it launches by hand).
 */
export const targetOnlyKinds = (script: ScriptInfo): ReadonlyArray<string> | null => {
  const kinds = script.file.bindings.map((binding) => binding.kind)
  if (kinds.length === 0) return null
  return kinds.some((kind) => kind === "workspace" || kind === "*") ? null : kinds
}

/** The filters of the list: all, the scripts of one target kind, or those with problems. */
export type ScriptFilter =
  | { readonly _tag: "All" }
  | { readonly _tag: "Kind"; readonly kind: string }
  | { readonly _tag: "Problems" }

/** Whether `script` passes `filter`. */
export const passes = (script: ScriptInfo, filter: ScriptFilter): boolean => {
  switch (filter._tag) {
    case "All":
      return true
    case "Kind":
      return script.file.bindings.some((binding) => binding.kind === filter.kind)
    case "Problems":
      return script.issues.length > 0
  }
}

/** The kinds of target the scripts launch from, each once, in their first order. */
export const kindsOf = (scripts: ReadonlyArray<ScriptInfo>): ReadonlyArray<string> => [
  ...new Set(scripts.flatMap((script) => script.file.bindings.map((binding) => binding.kind))),
]

/** The scripts the list shows: those that pass the filter and answer the search, by name. */
export const visibleScripts = (
  scripts: ReadonlyArray<ScriptInfo>,
  query: string,
  filter: ScriptFilter,
): ReadonlyArray<ScriptInfo> =>
  scripts
    .filter((script) => passes(script, filter) && matchesQuery(script, query))
    .toSorted((a, b) => a.name.localeCompare(b.name))

/**
 * The simple types the editor offers; a choice, a target or a list is written in `script.json`.
 * A script reads its inputs as an object, so plain several-line `text` is offered here.
 */
export const SIMPLE_TYPES = [
  "string",
  "text",
  "markdown",
  "number",
  "boolean",
  "url",
  "branch",
  "path",
  "date",
] as const
export type SimpleType = (typeof SIMPLE_TYPES)[number]

/** `type` when it is one the editor offers, else `null` (shown as written, not editable). */
export const simpleTypeOf = (type: FieldType): SimpleType | null =>
  typeof type === "string" && (SIMPLE_TYPES as ReadonlyArray<string>).includes(type)
    ? (type as SimpleType)
    : null

/** How a type reads when it is not a simple one: `choice`, `target`, `list`, `record`. */
export const complexTypeOf = (type: FieldType): "choice" | "target" | "list" | "record" | null =>
  typeof type === "string"
    ? null
    : "list" in type
      ? "list"
      : "record" in type
        ? "record"
        : "choice" in type
          ? "choice"
          : "target"

/** From how many scripts the list offers its search and filters. */
export const SEARCH_FROM = 4

/** How many scripts each filter keeps: all, each kind they launch from, those with problems. */
export const filterCounts = (
  scripts: ReadonlyArray<ScriptInfo>,
): {
  readonly all: number
  readonly kinds: ReadonlyArray<{ readonly kind: string; readonly count: number }>
  readonly problems: number
} => ({
  all: scripts.length,
  kinds: kindsOf(scripts).map((kind) => ({
    kind,
    count: scripts.filter((script) => passes(script, { _tag: "Kind", kind })).length,
  })),
  problems: scripts.filter((script) => script.issues.length > 0).length,
})

/** How long a just saved row stays lit. */
export const FLASH_MS = 2500

/** Whether the row of `name` is lit at `now`, saved as `saved`. */
export const flashes = (
  saved: { readonly name: string; readonly at: number } | null,
  name: string,
  now: number,
): boolean => saved !== null && saved.name === name && now - saved.at < FLASH_MS
