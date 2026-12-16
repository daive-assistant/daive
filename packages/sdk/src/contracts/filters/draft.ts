import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import {
  asGroup,
  completeFilter,
  condition,
  EMPTY_FILTER,
  type FilterCondition,
  type FilterError,
  type FilterGrammar,
  type FilterGroup,
  type FilterNode,
  parseFilter,
  printFilter,
} from "./filter.ts"

/**
 * The editor of a filter of conditions (a view or a filter the person makes), pure: what its text
 * and its conditions say of each other, and the edits of its tree. `FilterDialog` (the SDK's web
 * part) draws it for every plugin.
 */

/** A view or a filter the person made, as a plugin stores it: a name and its filter as text. */
export interface NamedFilter {
  readonly id: string
  readonly name: string
  readonly filter: string
}

/**
 * A filter the person made, as a list offers it (`CustomFilters`, the SDK's web part): conditions
 * of the plugin's own, named, that narrow whichever view is shown without being a view.
 */
export const FilterInfo = Schema.Struct({
  /** Unique among its plugin's filters: `f1`. */
  id: Schema.String.check(Schema.isPattern(/^[a-z][A-Za-z0-9]{0,39}$/)),
  label: Text,
})
export type FilterInfo = typeof FilterInfo.Type

/** The editor's state: the name, the tree of conditions, and the text as I typed it. */
export interface FilterDraft {
  /** `null` for a new one. */
  readonly id: string | null
  readonly name: string
  readonly tree: FilterGroup
  readonly text: string
  /** Why the text is not a filter; the tree then keeps what it last read. */
  readonly error: FilterError | null
}

/** The draft of one the person made, to change it. */
export const draftOfNamed = (grammar: FilterGrammar, named: NamedFilter): FilterDraft => {
  const parsed = parseFilter(grammar, named.filter)
  return {
    id: named.id,
    name: named.name,
    tree: parsed._tag === "Ok" ? parsed.filter : EMPTY_FILTER,
    text: named.filter,
    error: parsed._tag === "Ok" ? null : parsed.error,
  }
}

/** The draft of a new one, from a first tree (the list's own controls of now). */
export const newFilterDraft = (
  grammar: FilterGrammar,
  tree: FilterGroup = EMPTY_FILTER,
): FilterDraft => ({ id: null, name: "", tree, text: printFilter(grammar, tree), error: null })

/** The conditions changed: the text follows, what is not filled yet left out. */
export const withTree = (
  grammar: FilterGrammar,
  draft: FilterDraft,
  tree: FilterGroup,
): FilterDraft => ({
  ...draft,
  tree,
  text: printFilter(grammar, completeFilter(grammar, tree)),
  error: null,
})

/** The text changed: the conditions follow when it reads, else they stay and it says why. */
export const withText = (grammar: FilterGrammar, draft: FilterDraft, text: string): FilterDraft => {
  const parsed = parseFilter(grammar, text)
  return parsed._tag === "Ok"
    ? { ...draft, text, tree: parsed.filter, error: null }
    : { ...draft, text, error: parsed.error }
}

/** The filter the draft saves: its text when it reads, else nothing to save. */
export const filterOfDraft = (grammar: FilterGrammar, draft: FilterDraft): FilterGroup | null =>
  draft.error === null ? completeFilter(grammar, draft.tree) : null

/** Several values of one control as conditions: one, or a group where any of them holds. */
export const anyOf = (
  grammar: FilterGrammar,
  field: string,
  values: ReadonlyArray<string>,
): ReadonlyArray<FilterNode> => {
  const conditions = values.map((value) => condition(grammar, field, value))
  const [only] = conditions
  if (only === undefined) return []
  return conditions.length === 1
    ? [only]
    : [{ _tag: "Group", op: "or", not: false, items: conditions }]
}

// ——— The tree ———

/** Where a node is: the indexes from the top group down. */
export type NodePath = ReadonlyArray<number>

/** How deep groups may nest under the top one. */
export const MAX_DEPTH = 3

const mapAt = (
  group: FilterGroup,
  path: NodePath,
  change: (node: FilterNode) => ReadonlyArray<FilterNode>,
): FilterGroup => {
  const [index, ...rest] = path
  if (index === undefined) return group
  return {
    ...group,
    items: group.items.flatMap((item, at) => {
      if (at !== index) return [item]
      if (rest.length === 0) return change(item)
      return item._tag === "Group" ? [mapAt(item, rest, change)] : [item]
    }),
  }
}

/** The node at `path` replaced. */
export const replaceAt = (tree: FilterGroup, path: NodePath, node: FilterNode): FilterGroup =>
  path.length === 0 ? asGroup(node) : mapAt(tree, path, () => [node])

/** The node at `path` taken away. */
export const removeAt = (tree: FilterGroup, path: NodePath): FilterGroup =>
  mapAt(tree, path, () => [])

/** A node added at the end of the group at `path`. */
export const addAt = (tree: FilterGroup, path: NodePath, node: FilterNode): FilterGroup => {
  if (path.length === 0) return { ...tree, items: [...tree.items, node] }
  return mapAt(tree, path, (group) =>
    group._tag === "Group" ? [{ ...group, items: [...group.items, node] }] : [group],
  )
}

/** A condition on another field: its negation kept, its value only when the field stays. */
export const withField = (
  grammar: FilterGrammar,
  node: FilterCondition,
  field: string,
): FilterCondition =>
  condition(grammar, field, node.field === field ? node.value : "", { not: node.not })

/** A new group, to start from: one condition on `field`, any of its conditions holding. */
export const newGroup = (grammar: FilterGrammar, field: string): FilterGroup => ({
  _tag: "Group",
  op: "or",
  not: false,
  items: [condition(grammar, field)],
})
