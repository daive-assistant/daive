import { folded } from "./claudeCatalog.ts"
import { RULE_LISTS, type RuleList } from "./claudeSettings.ts"

/**
 * Settings > Claude: the permission rules of `permissions.allow`, `ask` and `deny`, read
 * as Claude Code reads them (`Tool`, `Tool(specifier)`, `mcp__server__tool`) and grouped by tool,
 * so that a long list stays readable. Pure.
 */

export type RuleLists = Readonly<Record<RuleList, ReadonlyArray<string>>>

/** What a rule names: a tool of Claude Code or of an MCP server, and what of it. */
export interface ParsedRule {
  readonly rule: string
  /** The group it is shown in: the tool (`Bash`) or the MCP server (`mcp__linear`). */
  readonly group: string
  readonly kind: "tool" | "mcp"
  /** What the group calls it: `git add:*`, `save_issue`; `null` for the whole tool or server. */
  readonly specifier: string | null
}

export const ruleOf = (rule: string): ParsedRule => {
  const text = rule.trim()
  if (text.startsWith("mcp__")) {
    const [, server = "", ...tool] = text.split("__")
    const name = tool.join("__")
    return {
      rule,
      group: `mcp__${server}`,
      kind: "mcp",
      specifier: name === "" || name === "*" ? null : name,
    }
  }
  const open = text.indexOf("(")
  if (open > 0 && text.endsWith(")")) {
    const specifier = text.slice(open + 1, -1)
    return {
      rule,
      group: text.slice(0, open),
      kind: "tool",
      specifier: specifier === "" || specifier === "*" ? null : specifier,
    }
  }
  return { rule, group: text, kind: "tool", specifier: null }
}

/** The name a group is shown under: the tool, or the MCP server without `mcp__`. */
export const groupLabel = (group: string): string =>
  group.startsWith("mcp__") ? group.slice("mcp__".length) : group

/** A rule is a tool's name, maybe with what of it between parentheses. */
export const isRule = (text: string): boolean => /^[A-Za-z_][\w.-]*(\(.*\))?$/s.test(text.trim())

export interface RuleGroup {
  readonly group: string
  readonly kind: "tool" | "mcp"
  readonly rules: ReadonlyArray<ParsedRule>
}

/**
 * The rules of a list in groups, those matching `query` only: Claude Code's tools first, then the
 * MCP servers, each by name; in a group, the whole tool first, then the rules as the file has
 * them.
 */
export const groupsOf = (rules: ReadonlyArray<string>, query = ""): ReadonlyArray<RuleGroup> => {
  const words = folded(query)
    .split(/\s+/)
    .filter((word) => word !== "")
  const groups = new Map<string, Array<ParsedRule>>()
  for (const rule of rules) {
    if (!words.every((word) => folded(rule).includes(word))) continue
    const parsed = ruleOf(rule)
    const group = groups.get(parsed.group)
    if (group === undefined) groups.set(parsed.group, [parsed])
    else group.push(parsed)
  }
  return [...groups.entries()]
    .map(([group, parsed]) => ({
      group,
      kind: parsed[0]?.kind ?? "tool",
      rules: parsed.toSorted((a, b) => Number(a.specifier !== null) - Number(b.specifier !== null)),
    }))
    .toSorted(
      (a, b) =>
        Number(a.kind === "mcp") - Number(b.kind === "mcp") ||
        groupLabel(a.group).localeCompare(groupLabel(b.group), "en", { sensitivity: "base" }),
    )
}

/** The other lists that hold the same rule: Claude Code reads deny, then ask, then allow. */
export const alsoIn = (lists: RuleLists, list: RuleList, rule: string): ReadonlyArray<RuleList> =>
  RULE_LISTS.filter((other) => other !== list && lists[other].includes(rule))

/** The lists with `rule` added to `list` (trimmed, once), or `null` when it is already there. */
export const withRule = (lists: RuleLists, list: RuleList, rule: string): RuleLists | null => {
  const text = rule.trim()
  if (lists[list].includes(text)) return null
  return { ...lists, [list]: [...lists[list], text] }
}

export const withoutRule = (lists: RuleLists, list: RuleList, rule: string): RuleLists => ({
  ...lists,
  [list]: lists[list].filter((one) => one !== rule),
})

/** The lists with `rule` moved from `from` to the end of `to`. */
export const movedRule = (
  lists: RuleLists,
  rule: string,
  from: RuleList,
  to: RuleList,
): RuleLists => {
  const without = withoutRule(lists, from, rule)
  return to === from || without[to].includes(rule)
    ? without
    : { ...without, [to]: [...without[to], rule] }
}
