import type { OperationInfo } from "@daive/sdk/contracts"

/** No filter: every plugin, or whatever a function does. */
export const ALL = "all"

/** What the list keeps. */
export interface FunctionsFilter {
  readonly query: string
  /** A plugin's id, or `ALL`. */
  readonly from: string
  readonly does: OperationInfo["effect"] | typeof ALL
}

/** The functions, each plugin's together, by the plugins' names; a plugin's in the order it gives. */
export const byPlugin = (
  functions: ReadonlyArray<OperationInfo>,
  nameOf: (plugin: string) => string,
): ReadonlyArray<OperationInfo> =>
  functions.toSorted((a, b) => nameOf(a.plugin).localeCompare(nameOf(b.plugin)))

/** Those `filter` keeps: every word asked is in its name, its words, its inputs or its outputs. */
export const filterFunctions = (
  functions: ReadonlyArray<OperationInfo>,
  { query, from, does }: FunctionsFilter,
  labelOf: (one: OperationInfo) => string,
): ReadonlyArray<OperationInfo> => {
  const asked = query.toLowerCase().split(/\s+/).filter(Boolean)
  return functions.filter((one) => {
    if (from !== ALL && one.plugin !== from) return false
    if (does !== ALL && one.effect !== does) return false
    const said = [
      one.id,
      labelOf(one),
      one.description,
      ...[...one.inputs, ...one.outputs].map((spec) => spec.name),
    ]
      .join(" ")
      .toLowerCase()
    return asked.every((word) => said.includes(word))
  })
}

/** How many functions each plugin has, in their order. */
export const countsOf = (functions: ReadonlyArray<OperationInfo>): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>()
  for (const { plugin } of functions) counts.set(plugin, (counts.get(plugin) ?? 0) + 1)
  return counts
}
