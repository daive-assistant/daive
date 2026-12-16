import { PluginsMessages, type Text } from "@daive/sdk/contracts"

/** What the order of loading reads of a plugin: the ids of the plugins it needs, and uses. */
export interface Needs {
  readonly dependencies?: ReadonlyArray<string> | undefined
  /** Loaded first when they are listed; never a reason to leave it out, but a loop is. */
  readonly uses?: ReadonlyArray<string> | undefined
}

/**
 * The ids of `found`, each after the plugins it needs and the listed ones it uses. A plugin that
 * needs one that is not listed or is left out, or that needs or uses itself through others, is
 * left out with why; one whose used plugin is not listed or is left out still loads.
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
      refused.set(id, PluginsMessages.text("needsItself", { through: [...visiting].join(", ") }))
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
