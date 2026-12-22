import { type FieldType, isListType, isRecordType } from "@daive/sdk/contracts"
import { type Completion, openReference, type ReferenceGroup } from "@daive/sdk/ui"
import {
  DATA_HEAD,
  INPUTS_HEAD,
  parseMarkdown,
  type Scope,
  scopeAtEnd,
} from "../../shared/markdown.ts"

/** The words of the list, in the reader's language. */
export interface CompletionWords {
  readonly inputs: string
  readonly data: string
  readonly item: (name: string) => string
  readonly blocks: string
  readonly if: string
  readonly else: string
  readonly each: string
  readonly close: string
  readonly type: (type: FieldType) => string
}

/** How deep the fields of a value are offered. */
const DEPTH = 4

/** What can be written under `path`: each value, the fields of an object in its place. */
const refsOf = (
  path: string,
  type: FieldType,
  depth = 0,
): ReadonlyArray<{ readonly path: string; readonly type: FieldType }> => {
  if (isRecordType(type) && depth < DEPTH) {
    return Object.entries(type.record).flatMap(([name, inner]) =>
      refsOf(`${path}.${name}`, inner, depth + 1),
    )
  }
  return [{ path, type }]
}

/** A name for the items of the list `path`: `inputs.features` gives `feature`. */
export const itemNameOf = (path: string, scope: Scope): string => {
  const last = path.split(".").at(-1) ?? ""
  const one = last.endsWith("ies")
    ? `${last.slice(0, -3)}y`
    : last.length > 1 && last.endsWith("s")
      ? last.slice(0, -1)
      : "item"
  const free = (name: string) => !scope.has(name) && name !== DATA_HEAD
  if (free(one)) return one
  let n = 2
  while (!free(`${one}${n}`)) n += 1
  return `${one}${n}`
}

/**
 * What completes the tag I am typing with the caret at `caret` of the template `text`, which reads
 * `scope`: after `{{`, a value or a block; after `{{#if`, a value; after `{{#each`, a list.
 */
export const completionOf = (
  text: string,
  caret: number,
  scope: Scope,
  words: CompletionWords,
): Completion | null => {
  const typing = openReference(text, caret)
  if (typing === null) return null
  const { from } = typing
  const [, block, ref = ""] = /^\s*#(if|each)\s+(.*)$/.exec(text.slice(from + 2, caret)) ?? []
  // The name of the item is mine to choose.
  if (/\s/.test(ref.trimStart())) return null
  const template = parseMarkdown(text.slice(0, from))
  const held = scopeAtEnd(template, scope)
  const groups: Array<ReferenceGroup> = [...held].flatMap(([head, type]) => {
    if (type === null) return []
    const items = refsOf(head, type)
      .filter((one) => block !== "each" || isListType(one.type))
      // An input or an output is always named.
      .filter((one) => one.path.includes(".") || ![INPUTS_HEAD, DATA_HEAD].includes(head))
      .map((one) => ({ path: one.path, type: words.type(one.type) }))
    const label =
      head === INPUTS_HEAD ? words.inputs : head === DATA_HEAD ? words.data : words.item(head)
    return items.length === 0 ? [] : [{ id: head, label, items }]
  })
  if (block === undefined) {
    const open = template.open.at(-1)?.kind
    groups.push({
      id: "blocks",
      label: words.blocks,
      items: [
        ...(open === undefined ? [] : [{ path: `/${open}`, type: words.close }]),
        ...(open === "if" ? [{ path: "else", type: words.else }] : []),
        { path: "#if", type: words.if },
        { path: "#each", type: words.each },
      ],
    })
  }
  const closing = /^[^{}\n]*\}\}/.exec(text.slice(caret))?.[0] ?? ""
  const tagOf = (path: string): string => {
    if (block === "if") return `{{#if ${path}}}`
    if (block === "each") return `{{#each ${path} as ${itemNameOf(path, held)}}}`
    // What it tests or goes through is picked next.
    if (path.startsWith("#")) return `{{${path} `
    return path.startsWith("/") || path === "else" ? `{{${path}}}` : `{{ ${path} }}`
  }
  return {
    from,
    query: block === undefined ? typing.query : ref.trim(),
    groups,
    insert: (path) => ({ from, to: caret + closing.length, text: tagOf(path) }),
  }
}
