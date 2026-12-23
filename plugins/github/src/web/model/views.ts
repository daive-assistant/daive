import {
  anyOf,
  draftOfNamed,
  EMPTY_FILTER,
  type FilterDraft,
  type FilterGroup,
  newFilterDraft,
} from "@daive/sdk/contracts"
import {
  condition,
  type FilterSubject,
  filterMatches,
  PULL_REQUEST_FILTER,
  subjectOf,
} from "../../shared/filter.ts"
import type {
  CustomFilter,
  CustomView,
  PullRequestItem,
  PullRequestView,
} from "../../shared/model.ts"
import { type ListQuery, stagesOfItem, viewShown } from "./list.ts"

/**
 * The editor of a view or a filter I make, pure: its first conditions from the list's own
 * controls, and how many synced pull requests pass it, with the matcher the server shows the
 * views with (`filterMatches`): what the preview says is what the view will list. The editor itself
 * is the SDK's (`FilterDialog`), on the core's language of conditions.
 */

/** A new view or filter starts from the list's controls of now: what I narrowed it by, I keep. */
export const filterOfQuery = (query: ListQuery): FilterGroup => ({
  ...EMPTY_FILTER,
  items: [
    ...anyOf(PULL_REQUEST_FILTER, "repo", query.repository),
    ...anyOf(PULL_REQUEST_FILTER, "author", query.author),
    ...anyOf(PULL_REQUEST_FILTER, "reviewer", query.reviewer),
    ...anyOf(PULL_REQUEST_FILTER, "assignee", query.assignee),
    // Every label of the control must be on it.
    ...query.labels.map((label) => condition("label", label)),
    ...anyOf(PULL_REQUEST_FILTER, "checks", query.checks),
    ...(query.drafts ? [] : [condition("draft", "", { not: true })]),
    ...(query.mainline ? [condition("mainline")] : []),
  ],
})

/** What a filter reads of a row of the list: its pull request at its blocks and its stage. */
export const subjectOfItem = (item: PullRequestItem): FilterSubject =>
  subjectOf(item.pullRequest, stagesOfItem(item))

/** How many of the synced pull requests pass `filter`: the rows a view of it lists. */
export const previewCount = (
  synced: ReadonlyArray<PullRequestItem>,
  filter: FilterGroup,
  me: string | null,
): number => synced.filter((item) => filterMatches(filter, subjectOfItem(item), me)).length

/**
 * What a filter would leave of the view shown ("4 of 12"): the rows of the view at the stage
 * shown that pass it, and how many the view has there.
 */
export const filterPreviewOf = (
  views: ReadonlyArray<PullRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
  filter: FilterGroup,
  me: string | null,
): { readonly count: number; readonly total: number } => {
  const rows = (viewShown(views, query.view)?.items ?? []).filter(
    (item) =>
      query.stage === null ||
      item.stage === query.stage ||
      (item.blocks as ReadonlyArray<string>).includes(query.stage),
  )
  return {
    count: rows.filter((item) => filterMatches(filter, subjectOfItem(item), me)).length,
    total: rows.length,
  }
}

/** The draft of a view or a filter I made, to change it. */
export const draftOfMade = (made: CustomView | CustomFilter): FilterDraft =>
  draftOfNamed(PULL_REQUEST_FILTER, made)

/** The draft of a new view or filter, from the list's controls of now. */
export const newDraft = (query: ListQuery): FilterDraft =>
  newFilterDraft(PULL_REQUEST_FILTER, filterOfQuery(query))
