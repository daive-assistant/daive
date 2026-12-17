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
import { type MergeRequest, PIPELINE_STATUSES, STAGE_IDS } from "./model.ts"

/**
 * The filter of a view or a filter I make on merge requests (`label:backend AND (author:bob OR
 * author:alice) AND NOT draft`): the core's language of conditions (`filters/filter.ts` of the
 * contracts) on GitLab's fields, also the language of the sync queries. Pure, read by the server
 * (what to sync and what to ask GitLab for it, which views and filters a merge request is in) and
 * by the web (the editor, its preview): one matcher, so a preview is what the view lists.
 */

/** The fields a condition reads, in the order the editor offers them. */
export const FILTER_FIELDS = [
  "project",
  "author",
  "reviewer",
  "assignee",
  "label",
  "pipeline",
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
  project: "path",
  author: "person",
  reviewer: "person",
  assignee: "person",
  label: "label",
  pipeline: "choice",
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
  pipeline: PIPELINE_STATUSES,
  stage: STAGE_IDS,
}

/** The fields of a merge request's filters, for the core's parser, matcher and editor. */
export const MERGE_REQUEST_FILTER: FilterGrammar = {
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
): FilterCondition => conditionIn(MERGE_REQUEST_FILTER, field, value, more)

/** The filter `text` writes, or why it is not one. An empty text keeps every merge request. */
export const parseFilter = (text: string): ParsedFilter => parseIn(MERGE_REQUEST_FILTER, text)

/** The text of a filter, as the editor's text field shows it and as it is stored. */
export const printFilter = (filter: FilterNode): string => printIn(MERGE_REQUEST_FILTER, filter)

/** The filter as the editor builds it: what is not filled yet left out. */
export const completeFilter = (filter: FilterGroup): FilterGroup =>
  completeIn(MERGE_REQUEST_FILTER, filter)

/** What a condition reads of a merge request. */
export interface FilterSubject {
  readonly project: string
  readonly author: string
  readonly reviewers: ReadonlyArray<string>
  readonly assignees: ReadonlyArray<string>
  readonly labels: ReadonlyArray<string>
  readonly pipeline: string
  readonly stages: ReadonlyArray<string>
  readonly draft: boolean
  readonly conflicts: boolean
  readonly approved: boolean
  readonly title: string
  readonly sourceBranch: string
  readonly targetBranch: string
  /** Its project's default branch, `null` when unknown: then it is not into it. */
  readonly defaultBranch: string | null
  readonly threads: number
}

/** What the filter of a view reads of a merge request, at `stages` (its blocks and its stage). */
export const subjectOf = (mr: MergeRequest, stages: ReadonlyArray<string>): FilterSubject => ({
  project: mr.project,
  author: mr.author,
  reviewers: mr.reviewers,
  assignees: mr.extras.assignees.map((one) => one.username),
  labels: mr.labels,
  pipeline: mr.pipeline,
  stages,
  draft: mr.draft,
  conflicts: mr.hasConflicts,
  approved: mr.approved,
  title: mr.title,
  sourceBranch: mr.sourceBranch,
  targetBranch: mr.targetBranch,
  defaultBranch: mr.defaultBranch,
  threads: mr.unresolvedThreads,
})

/** What each field of the grammar reads of a merge request, for the core's matcher. */
export const fieldsOfSubject = (
  subject: FilterSubject,
): Readonly<Record<FilterField, SubjectValue>> => ({
  project: subject.project,
  author: subject.author,
  reviewer: subject.reviewers,
  assignee: subject.assignees,
  label: subject.labels,
  pipeline: subject.pipeline,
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

/** Whether a merge request passes `filter`; `me` is the person's username, for `me`. */
export const filterMatches = (
  filter: FilterNode,
  subject: FilterSubject,
  me: string | null,
): boolean => matchesIn(MERGE_REQUEST_FILTER, filter, fieldsOfSubject(subject), me)

// ——— What is synced ———

/**
 * The sync queries unless the person says otherwise (Settings › Plugins › GitLab): my merge
 * requests (written by me or assigned to me) and those I review, one GitLab list each.
 */
export const DEFAULT_SYNC_QUERIES: ReadonlyArray<string> = [
  "author:@me",
  "assignee:@me",
  "reviewer:@me",
]

// ——— What GitLab narrows ———

/** Where a sync query's merge requests are listed, and what GitLab narrows them by. */
export interface ListScope {
  /** A project or group path GitLab lists from (`team/api`), `null` for every one I can see. */
  readonly path: string | null
  readonly params: Readonly<Record<string, string>>
}

/** The username `me` stands for; `me` matches nobody while the person is not known. */
const personOf = (value: string, me: string | null): string | null =>
  value.toLowerCase() === "me" || value.toLowerCase() === "@me" ? me : value.replace(/^@/, "")

/**
 * What of `filter` GitLab can narrow the list by: the conditions every merge request the query
 * keeps must meet (at the top, joined by AND). The rest is checked by Daive on what GitLab gave,
 * once read, so the sync is right whatever GitLab narrowed; this only reads fewer of them.
 */
export const listScopeOf = (filter: FilterGroup, me: string | null): ListScope => {
  if (filter.not || (filter.op === "or" && filter.items.length > 1))
    return { path: null, params: {} }
  const conditions = filter.items.filter(
    (item): item is FilterCondition => item._tag === "Condition" && item.op === "is",
  )
  const params: Record<string, string> = {}
  const once = (field: FilterField, not: boolean) => {
    const found = conditions.filter((one) => one.field === field && one.not === not)
    return found.length === 1 ? found[0] : undefined
  }
  const person = (field: FilterField, name: string) => {
    const found = once(field, false)
    const who = found === undefined ? null : personOf(found.value, me)
    if (who !== null) params[name] = who
  }
  person("author", "author_username")
  person("reviewer", "reviewer_username")
  person("assignee", "assignee_username")
  const notAuthor = once("author", true)
  const notWho = notAuthor === undefined ? null : personOf(notAuthor.value, me)
  if (notWho !== null) params["not[author_username]"] = notWho
  // GitLab separates labels by commas: a label that holds one is checked by Daive alone.
  const labelsOf = (not: boolean) =>
    conditions
      .filter((one) => one.field === "label" && one.not === not && !one.value.includes(","))
      .map((one) => one.value)
  const labels = labelsOf(false)
  if (labels.length > 0) params.labels = labels.join(",")
  const notLabels = labelsOf(true)
  if (notLabels.length > 0) params["not[labels]"] = notLabels.join(",")
  const draft = conditions.filter((one) => one.field === "draft")
  if (draft.length === 1 && draft[0] !== undefined) params.wip = draft[0].not ? "no" : "yes"
  const branch = (field: FilterField, name: string) => {
    const found = once(field, false)
    if (found !== undefined && !found.value.includes("*")) params[name] = found.value
  }
  branch("branch", "source_branch")
  branch("target", "target_branch")
  const project = once("project", false)
  return { path: project === undefined ? null : project.value.replace(/\/+$/, ""), params }
}
