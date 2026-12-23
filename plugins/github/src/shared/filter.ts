import {
  type ConditionType,
  completeFilter as completeIn,
  condition as conditionIn,
  type FilterCondition,
  type FilterGrammar,
  type FilterGroup,
  type FilterNode,
  filterMatches as matchesIn,
  type ParsedFilter,
  parseFilter as parseIn,
  printFilter as printIn,
  type SubjectValue,
} from "@daive/sdk/contracts"
import { CHECKS_STATUSES, type PullRequest, STAGE_IDS } from "./model.ts"

/**
 * The filter of a view or a filter I make on pull requests (`label:backend AND (author:bob OR
 * author:alice) AND NOT draft`): the core's language of conditions (`filters/filter.ts` of the
 * contracts) on GitHub's fields. What is copied is asked in GitHub's own search syntax (`syncQueries`); this
 * only sorts what was copied. Pure, read by the server (which views and filters a pull request is
 * in) and by the web (the editor, its preview): one matcher, so a preview is what the view lists.
 */

/** The fields a condition reads, in the order the editor offers them. */
export const FILTER_FIELDS = [
  "repo",
  "author",
  "reviewer",
  "assignee",
  "label",
  "checks",
  "stage",
  "draft",
  "conflicts",
  "approved",
  "title",
  "branch",
  "target",
  "mainline",
  "threads",
] as const
export type FilterField = (typeof FILTER_FIELDS)[number]

export const FIELD_TYPES: Readonly<Record<FilterField, ConditionType>> = {
  repo: "path",
  author: "person",
  reviewer: "person",
  assignee: "person",
  label: "label",
  checks: "choice",
  stage: "choice",
  draft: "flag",
  conflicts: "flag",
  approved: "flag",
  title: "contains",
  branch: "glob",
  target: "glob",
  mainline: "flag",
  threads: "number",
}

/** The values a `choice` field takes. */
export const CHOICES: Readonly<Partial<Record<FilterField, ReadonlyArray<string>>>> = {
  checks: CHECKS_STATUSES,
  stage: STAGE_IDS,
}

/** The fields of a pull request's filters, for the core's parser, matcher and editor. */
export const PULL_REQUEST_FILTER: FilterGrammar = {
  fields: FILTER_FIELDS.map((name) => ({
    name,
    type: FIELD_TYPES[name],
    choices: CHOICES[name],
  })),
}

export { asGroup, EMPTY_FILTER } from "@daive/sdk/contracts"
export type { FilterCondition, FilterGroup, FilterNode }

export const condition = (
  field: FilterField,
  value = "",
  more: Partial<Pick<FilterCondition, "op" | "not">> = {},
): FilterCondition => conditionIn(PULL_REQUEST_FILTER, field, value, more)

/** The filter `text` writes, or why it is not one. An empty text keeps every pull request. */
export const parseFilter = (text: string): ParsedFilter => parseIn(PULL_REQUEST_FILTER, text)

/** The text of a filter, as the editor's text field shows it and as it is stored. */
export const printFilter = (filter: FilterNode): string => printIn(PULL_REQUEST_FILTER, filter)

/** The filter as the editor builds it: what is not filled yet left out. */
export const completeFilter = (filter: FilterGroup): FilterGroup =>
  completeIn(PULL_REQUEST_FILTER, filter)

/** What a condition reads of a pull request. */
export interface FilterSubject {
  readonly repository: string
  readonly author: string
  readonly reviewers: ReadonlyArray<string>
  readonly assignees: ReadonlyArray<string>
  readonly labels: ReadonlyArray<string>
  readonly checks: string
  readonly stages: ReadonlyArray<string>
  readonly draft: boolean
  readonly conflicts: boolean
  readonly approved: boolean
  readonly title: string
  readonly sourceBranch: string
  readonly targetBranch: string
  /** Its repository's default branch, `null` when unknown: then it is not into it. */
  readonly defaultBranch: string | null
  readonly threads: number
}

/** What the filter of a view reads of a pull request, at `stages` (its blocks and its stage). */
export const subjectOf = (pr: PullRequest, stages: ReadonlyArray<string>): FilterSubject => ({
  repository: pr.repository,
  author: pr.author,
  reviewers: pr.reviewers,
  assignees: pr.extras.assignees.map((one) => one.username),
  labels: pr.labels,
  checks: pr.checks,
  stages,
  draft: pr.draft,
  conflicts: pr.hasConflicts,
  approved: pr.approved,
  title: pr.title,
  sourceBranch: pr.sourceBranch,
  targetBranch: pr.targetBranch,
  defaultBranch: pr.defaultBranch,
  threads: pr.unresolvedThreads,
})

/** What each field of the grammar reads of a pull request, for the core's matcher. */
export const fieldsOfSubject = (
  subject: FilterSubject,
): Readonly<Record<FilterField, SubjectValue>> => ({
  repo: subject.repository,
  author: subject.author,
  reviewer: subject.reviewers,
  assignee: subject.assignees,
  label: subject.labels,
  checks: subject.checks,
  stage: subject.stages,
  draft: subject.draft,
  conflicts: subject.conflicts,
  approved: subject.approved,
  title: subject.title,
  branch: subject.sourceBranch,
  target: subject.targetBranch,
  mainline: subject.defaultBranch !== null && subject.targetBranch === subject.defaultBranch,
  threads: subject.threads,
})

/** Whether a pull request passes `filter`; `me` is the person's login, for `me`. */
export const filterMatches = (
  filter: FilterNode,
  subject: FilterSubject,
  me: string | null,
): boolean => matchesIn(PULL_REQUEST_FILTER, filter, fieldsOfSubject(subject), me)
