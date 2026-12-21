import {
  type ConditionType,
  type FilterGrammar,
  type FilterGroup,
  type FilterNode,
  filterMatches,
  type ParsedFilter,
  parseFilter,
  printFilter,
  type SubjectValue,
} from "@daive/sdk/contracts"
import { type Issue, isOpen, openBlockersOf, STATE_TYPES } from "./model.ts"

/**
 * The filter of a view or of the list (`team:ENG AND cycle:current AND NOT blocked`): the core's
 * language of conditions on Linear's fields. Neither the stage nor the step is a field: a view
 * shared in git must say the same thing for everyone. Pure, read by the server (which issues a
 * view lists, which Linear views to follow) and by the web (the editor, the field above the list).
 */

/** The fields a condition reads, in the order the editor offers them. */
export const FILTER_FIELDS = [
  "team",
  "state",
  "label",
  "project",
  "linear_view",
  "parent",
  "state_type",
  "priority",
  "cycle",
  "assignee",
  "estimate",
  "blocked",
  "overdue",
  "title",
  "key",
] as const
export type FilterField = (typeof FILTER_FIELDS)[number]

export const FIELD_TYPES: Readonly<Record<FilterField, ConditionType>> = {
  team: "label",
  state: "label",
  label: "label",
  project: "label",
  linear_view: "label",
  parent: "label",
  state_type: "choice",
  priority: "choice",
  cycle: "choice",
  assignee: "person",
  estimate: "number",
  blocked: "flag",
  overdue: "flag",
  title: "contains",
  key: "contains",
}

/** Linear's priorities by name, in the order of its numbers (0 none, 1 urgent… 4 low). */
export const PRIORITY_NAMES = ["none", "urgent", "high", "medium", "low"] as const
export type PriorityName = (typeof PRIORITY_NAMES)[number]

/** The values a `choice` field takes. */
export const CHOICES: Readonly<Partial<Record<FilterField, ReadonlyArray<string>>>> = {
  state_type: STATE_TYPES,
  priority: ["urgent", "high", "medium", "low", "none"],
  cycle: ["current", "none"],
}

/** The fields of an issue's filters, for the core's parser, matcher and editor. */
export const ISSUE_FILTER: FilterGrammar = {
  fields: FILTER_FIELDS.map((name) => ({
    name,
    type: FIELD_TYPES[name],
    choices: CHOICES[name],
  })),
}

export { EMPTY_FILTER } from "@daive/sdk/contracts"
export type { FilterGroup, FilterNode }

/** The words that join conditions: a text that holds one is a filter, not a search. */
const KEYWORDS: ReadonlySet<string> = new Set(["and", "or", "not"])

/** The `flag` fields: a word alone that names one is a condition. */
const FLAGS: ReadonlySet<string> = new Set<string>(FILTER_FIELDS.filter((field) => FIELD_TYPES[field] === "flag"))

/** Whether `text` is words to look for, not conditions: no `:`, `>`, `<`, parenthesis, keyword or flag. */
const isSearch = (text: string): boolean =>
  !/[:<>()]/.test(text) &&
  text
    .split(/\s+/)
    .every(
      (word) =>
        !KEYWORDS.has(word.toLowerCase()) &&
        !FLAGS.has(word.replace(/^-/, "").toLowerCase()),
    )

/**
 * The filter of the field above the list: words alone (`vat`, `round vat`) look in the title and
 * the key (`title:"vat" OR key:"vat"`); anything else is read as conditions, or says why not.
 */
export const filterOf = (text: string): ParsedFilter => {
  const trimmed = text.trim()
  if (trimmed === "" || !isSearch(trimmed)) return parseFilter(ISSUE_FILTER, text)
  const value = trimmed.replace(/\s+/g, " ")
  return {
    _tag: "Ok",
    filter: {
      _tag: "Group",
      op: "or",
      not: false,
      items: (["title", "key"] as const).map((field) => ({
        _tag: "Condition" as const,
        field,
        op: "is" as const,
        value,
        not: false,
      })),
    },
  }
}

/** The text of a filter, as the editor shows it and as a view's file keeps it. */
export const printIssueFilter = (filter: FilterNode): string => printFilter(ISSUE_FILTER, filter)

/** The ids of the Linear views a filter names (`linear_view:<id>`), negated or not, once each. */
export const linearViewsOf = (filter: FilterNode): ReadonlyArray<string> => {
  const found = new Set<string>()
  const walk = (node: FilterNode) => {
    if (node._tag === "Group") node.items.forEach(walk)
    else if (node.field === "linear_view" && node.value !== "") found.add(node.value)
  }
  walk(filter)
  return [...found]
}

/** What the filter reads of an issue, besides the issue itself. */
export interface IssueContext {
  /** The ids of the Linear views that hold it, as the source `view` read them. */
  readonly linearViews: ReadonlyArray<string>
  /** Today, `YYYY-MM-DD`: an open issue due before is overdue. */
  readonly today: string
}

/** What each field of the grammar reads of an issue, for the core's matcher. */
export const fieldsOfIssue = (
  issue: Issue,
  context: IssueContext,
): Readonly<Record<FilterField, SubjectValue>> => ({
  team: issue.team.key,
  state: issue.state.name,
  label: issue.labels.map((label) => label.name),
  project: issue.project?.name ?? null,
  linear_view: context.linearViews,
  parent: issue.parent?.key ?? null,
  state_type: issue.state.type,
  priority: PRIORITY_NAMES[issue.priority],
  // An issue in a cycle that is not the current one meets neither `current` nor `none`.
  cycle: issue.cycle === null ? "none" : issue.cycle.current ? "current" : [],
  assignee: issue.assignee?.handle ?? null,
  estimate: issue.estimate,
  blocked: openBlockersOf(issue).length > 0,
  overdue: isOpen(issue) && issue.dueDate !== null && issue.dueDate.slice(0, 10) < context.today,
  title: issue.title,
  key: issue.key,
})

/** Whether an issue passes `filter`; `me` is my handle in Linear, for `assignee:me`. */
export const issueMatches = (
  filter: FilterNode,
  issue: Issue,
  context: IssueContext,
  me: string | null,
): boolean => filterMatches(ISSUE_FILTER, filter, fieldsOfIssue(issue, context), me)

/** `YYYY-MM-DD` of `at`, in UTC. */
export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10)

/** A filter that keeps everything, as a group. */
export const isEmptyFilter = (filter: FilterGroup): boolean => filter.items.length === 0
