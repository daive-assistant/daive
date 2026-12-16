import { PluginsMessages, type Text } from "@daive/sdk/contracts"

/** What the order of loading reads of a plugin: the ids of the plugins it needs, and uses. */
export interface Needs {
  readonly dependencies?: ReadonlyArray<string> | undefined
  /** Loaded first when they are listed; never a reason to leave it out, but a loop is. */
  readonly uses?: ReadonlyArray<string> | undefined
}

/**
 * The ids of `found`, each after the plugins it needs and the listed ones it uses. A plugin that
 * needs one that is not listed or is left out is left out with why; so is every plugin of a loop
 * of needs or uses, whatever the order they are listed in. One whose used plugin is not listed or
 * is left out for its own reasons still loads.
 */
export const loadOrder = (
  found: ReadonlyMap<string, Needs>,
): { readonly order: ReadonlyArray<string>; readonly refused: ReadonlyMap<string, Text> } => {
  const order: Array<string> = []
  const refused = new Map<string, Text>()
  const visiting = new Set<string>()
  const visit = (id: string): boolean => {
    if (order.includes(id)) return true
    if (refused.has(id)) return false
    if (visiting.has(id)) {
      // Every plugin of the loop is left out, whichever was listed first: the loop is from `id`
      // to the one being visited, in the order they were reached.
      const path = [...visiting]
      const loop = path.slice(path.indexOf(id))
      const through = loop.join(", ")
      for (const member of loop) {
        if (!refused.has(member))
          refused.set(member, PluginsMessages.text("needsItself", { through }))
      }
      return false
    }
    visiting.add(id)
    for (const used of found.get(id)?.uses ?? []) {
      if (!found.has(used)) continue
      // Left out for its own reasons, it is done without; through a loop back here, not.
      visit(used)
      if (refused.has(id)) break
    }
    for (const needed of refused.has(id) ? [] : (found.get(id)?.dependencies ?? [])) {
      // A loop back here already said why: it needs itself.
      if ((!found.has(needed) || !visit(needed)) && !refused.has(id)) {
        refused.set(id, PluginsMessages.text("needsFailed", { needs: needed }))
      }
      if (refused.has(id)) break
    }
    visiting.delete(id)
    if (refused.has(id)) return false
    order.push(id)
    return true
  }
  for (const id of found.keys()) visit(id)
  return { order, refused }
}
