import type { TargetRef } from "@daive/sdk/contracts"
import { listParam, oneOfParam, paramsOf, type QueryCodec, searchOf } from "@daive/sdk/web"
import {
  CLOSE_REASONS,
  type CloseReason,
  ISSUE_KIND,
  type Issue,
  type IssueItem,
  type IssueStageId,
  type LabelLook,
} from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import { fold } from "./list.ts"

/** What the list of issues shows, from the copied ones and the route's query. Pure. */

/** The stages of the list: only open issues are copied. */
export const LISTED_STAGES = [
  "blocked",
  "todo",
  "inProgress",
] as const satisfies ReadonlyArray<IssueStageId>
export type ListedStage = (typeof LISTED_STAGES)[number]

/** The list's state, kept in the route's query. */
export interface IssuesQuery {
  readonly stage: ListedStage | null
  readonly q: string
  readonly repository: ReadonlyArray<string>
  /** Every one must be on the issue. */
  readonly labels: ReadonlyArray<string>
}

export const ISSUES_CODEC: QueryCodec<IssuesQuery> = {
  decode: (params) => ({
    stage: oneOfParam(params, "stage", LISTED_STAGES) ?? null,
    q: params.get("q") ?? "",
    repository: listParam(params, "repo"),
    labels: listParam(params, "labels"),
  }),
  encode: ({ stage, q, repository, labels }) =>
    searchOf(paramsOf({ stage, q: q.trim() === "" ? null : q, repo: repository, labels })),
}

/** An issue as the catalog names it. */
export const issueRefOf = (issue: Pick<Issue, "id">): TargetRef => ({
  kind: ISSUE_KIND,
  id: issue.id,
})

/** Whether every word is in its reference, title, author or assignees (`#41` too). */
const matchesText = (issue: Issue, text: string): boolean => {
  const haystack = fold(
    [
      referenceOf(issue),
      issue.title,
      ...[issue.author, ...issue.assignees].flatMap((one) => [one.username, one.name]),
    ].join(" "),
  )
  return fold(text)
    .split(/\s+/)
    .every((word) => haystack.includes(word.replace(/^#/, "")))
}

const matches = (query: IssuesQuery) => (item: IssueItem) => {
  const { issue } = item
  return (
    (query.repository.length === 0 || query.repository.includes(issue.repository)) &&
    query.labels.every((label) => issue.labels.some((one) => one.name === label)) &&
    matchesText(issue, query.q)
  )
}

export interface IssuesModel {
  /** The rows to draw, the latest activity first. */
  readonly rows: ReadonlyArray<IssueItem>
  /** How many the stage has, and how many the filters leave (`null` without any). */
  readonly loaded: number
  readonly matching: number | null
  /** How many the filters leave, in all and at each stage. */
  readonly all: number
  readonly counts: Readonly<Record<ListedStage, number>>
}

export const issuesModel = (items: ReadonlyArray<IssueItem>, query: IssuesQuery): IssuesModel => {
  const passing = items
    .filter(matches(query))
    .toSorted((a, b) => b.issue.updatedAt.localeCompare(a.issue.updatedAt))
  const at = (some: ReadonlyArray<IssueItem>, stage: ListedStage | null) =>
    stage === null ? some : some.filter((one) => one.stage === stage)
  const rows = at(passing, query.stage)
  const filtered = query.q.trim() !== "" || query.repository.length > 0 || query.labels.length > 0
  return {
    rows,
    loaded: at(items, query.stage).length,
    matching: filtered ? rows.length : null,
    all: passing.length,
    counts: {
      blocked: at(passing, "blocked").length,
      todo: at(passing, "todo").length,
      inProgress: at(passing, "inProgress").length,
    },
  }
}

/** What the controls offer: every repository and label of the copied issues, with their counts. */
export const issueOptionsOf = (items: ReadonlyArray<IssueItem>) => {
  const repositories = new Map<string, number>()
  const labels = new Map<string, { readonly label: LabelLook; readonly count: number }>()
  for (const { issue } of items) {
    repositories.set(issue.repository, (repositories.get(issue.repository) ?? 0) + 1)
    for (const label of issue.labels) {
      labels.set(label.name, { label, count: (labels.get(label.name)?.count ?? 0) + 1 })
    }
  }
  return {
    repositories: [...repositories].sort(([a], [b]) => a.localeCompare(b)),
    labels: [...labels.values()].sort((a, b) => a.label.name.localeCompare(b.label.name)),
  }
}

/** What I may do of the state of an issue: open it again, or close it with a reason. */
export const statesAfter = (issue: Pick<Issue, "state">): ReadonlyArray<"open" | CloseReason> =>
  issue.state === "closed" ? ["open"] : CLOSE_REASONS
