/** A run of a tree, as the places see it: `busy` while it works (`preparing` or `running`). */
export interface TreeNode {
  readonly id: string
  readonly parent: string | null
  readonly busy: boolean
}

/**
 * The places a forest of runs takes. A place is taken by a busy node with no busy descendant: a
 * parent that waits for its steps lends its own.
 */
export const placesOf = (nodes: ReadonlyArray<TreeNode>) => {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  /** Its ancestors present in `nodes`, the nearest first. */
  const ancestorsOf = (id: string): ReadonlyArray<TreeNode> => {
    const found = new Map<string, TreeNode>()
    const parentOf = (node: TreeNode | undefined) =>
      node?.parent === null || node?.parent === undefined ? undefined : byId.get(node.parent)
    for (let node = parentOf(byId.get(id)); node !== undefined; node = parentOf(node)) {
      if (found.has(node.id) || node.id === id) break // a file edited by hand may loop
      found.set(node.id, node)
    }
    return [...found.values()]
  }
  const covered = new Set(
    nodes.filter((node) => node.busy).flatMap((node) => ancestorsOf(node.id).map((it) => it.id)),
  )
  return {
    ancestorsOf,
    /** The busy nodes that take a place. */
    leaves: nodes.filter((node) => node.busy && !covered.has(node.id)),
    /** Starting `id` takes no place of its own: its nearest busy ancestor lends one. */
    lent: (id: string): boolean => {
      const nearest = ancestorsOf(id).find((node) => node.busy)
      return nearest !== undefined && !covered.has(nearest.id)
    },
  }
}
