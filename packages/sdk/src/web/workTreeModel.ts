import type { WorkNode } from "../contracts/index.ts"

/** The ids under each parent (`null`: the roots), in the order they started. */
export type WorkShape = ReadonlyMap<string | null, ReadonlyArray<string>>

const NONE: ReadonlyArray<string> = []

/**
 * Where each node of `nodes` hangs: under its parent, or at the root when its parent is missing
 * or loops back to it (the first of a loop met in `nodes`' order then stands at the root, and the
 * others under it), so that every node is there once. Siblings in the order they started, then
 * in `nodes`' order. Pure.
 */
export const treeOf = (
  nodes: Iterable<Pick<WorkNode, "id" | "parent" | "startedAt">>,
): WorkShape => {
  const all = [...nodes]
  const known = new Map(all.map((node) => [node.id, node] as const))
  const parentOf = new Map<string, string | null>()
  for (const node of all) {
    parentOf.set(node.id, node.parent !== null && known.has(node.parent) ? node.parent : null)
  }
  // What reaches a root; a walk that meets itself breaks the loop where it came in.
  const rooted = new Set<string>()
  for (const node of all) {
    const path: Array<string> = []
    const onPath = new Set<string>()
    let at: string | null = node.id
    while (at !== null && !rooted.has(at)) {
      if (onPath.has(at)) {
        parentOf.set(at, null)
        break
      }
      onPath.add(at)
      path.push(at)
      at = parentOf.get(at) ?? null
    }
    for (const id of path) rooted.add(id)
  }
  const order = new Map(all.map((node, index) => [node.id, index] as const))
  const children = new Map<string | null, Array<string>>()
  for (const node of all) {
    const parent = parentOf.get(node.id) ?? null
    const list = children.get(parent) ?? []
    list.push(node.id)
    children.set(parent, list)
  }
  for (const list of children.values()) {
    list.sort((a, b) => {
      const first = known.get(a)
      const second = known.get(b)
      const by = (first?.startedAt ?? 0) - (second?.startedAt ?? 0)
      return by !== 0 ? by : (order.get(a) ?? 0) - (order.get(b) ?? 0)
    })
  }
  return children
}

/** The ids under `parent` in `shape`; the same empty array when none. Pure. */
export const childrenIn = (shape: WorkShape, parent: string | null): ReadonlyArray<string> =>
  shape.get(parent) ?? NONE

/** Whether two lists of ids are the same ids in the same order. Pure. */
export const sameIds = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
  a === b || (a.length === b.length && a.every((id, index) => id === b[index]))

/** Whether a node at `level` (1 for the first shown) is open at first, when `open` levels show. Pure. */
export const openAtFirst = (level: number, open: number): boolean => level < open

/** How long the first `x` stays armed before a second one stops (ms), as on a session's page. */
export const STOP_ARMED_MS = 3_000

/** How long the letters typed to find a row add up (ms). */
export const TYPEAHEAD_MS = 600

/**
 * The index of the next name, after `from` and around, that starts with `typed` (case aside);
 * a single letter typed again goes on to the next. `null` when none. Pure.
 */
export const typeaheadIn = (
  names: ReadonlyArray<string>,
  from: number,
  typed: string,
): number | null => {
  const wanted = typed.toLocaleLowerCase()
  if (wanted === "" || names.length === 0) return null
  // The same letter again: the next that starts with it.
  const repeated = [...wanted].every((letter) => letter === wanted[0])
  const prefix = repeated ? wanted.slice(0, 1) : wanted
  const start = repeated || wanted.length === 1 ? from + 1 : from
  for (let step = 0; step < names.length; step++) {
    const index = (start + step) % names.length
    if ((names[index] ?? "").toLocaleLowerCase().startsWith(prefix)) return index
  }
  return null
}
