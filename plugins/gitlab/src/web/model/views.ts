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
  MERGE_REQUEST_FILTER,
  subjectOf,
} from "../../shared/filter.ts"
import type {
  CustomFilter,
  CustomView,
  MergeRequestItem,
  MergeRequestView,
} from "../../shared/model.ts"
import { type ListQuery, stagesOfItem, viewShown } from "./list.ts"

/**
 * The editor of a view or a filter I make, pure: its first conditions from the list's own
 * controls, and how many merge requests already read pass it. The editor itself is the SDK's
 * (`FilterDialog`), on the core's language of conditions.
 */

/** A new view or filter starts from the list's controls of now: what I narrowed it by, I keep. */
export const filterOfQuery = (query: ListQuery): FilterGroup => ({
  ...EMPTY_FILTER,
  items: [
    ...anyOf(MERGE_REQUEST_FILTER, "project", query.project),
    ...anyOf(MERGE_REQUEST_FILTER, "author", query.author),
    ...anyOf(MERGE_REQUEST_FILTER, "reviewer", query.reviewer),
    ...anyOf(MERGE_REQUEST_FILTER, "assignee", query.assignee),
    // Every label of the control must be on it.
    ...query.labels.map((label) => condition("label", label)),
    ...anyOf(MERGE_REQUEST_FILTER, "pipeline", query.pipeline),
    ...(query.drafts ? [] : [condition("draft", "", { not: true })]),
    ...(query.mainline ? [condition("mainline")] : []),
  ],
})

/** What a filter reads of a row of the list: its merge request at its blocks and its stage. */
export const subjectOfItem = (item: MergeRequestItem): FilterSubject =>
  subjectOf(item.mergeRequest, stagesOfItem(item))

/** The merge requests of `views`, each once, whatever the views it is in. */
const distinct = (views: ReadonlyArray<MergeRequestView>): ReadonlyArray<MergeRequestItem> => {
  const seen = new Map<string, MergeRequestItem>()
  for (const item of views.flatMap((view) => view.items)) seen.set(item.mergeRequest.id, item)
  return [...seen.values()]
}

/** How many merge requests already read pass `filter`: each once, whatever the views it is in. */
export const previewCount = (
  views: ReadonlyArray<MergeRequestView>,
  filter: FilterGroup,
  me: string | null,
): number => distinct(views).filter((item) => filterMatches(filter, subjectOfItem(item), me)).length

/**
 * What a filter would leave of the view shown ("4 of 12"): the rows of the view at the stage
 * shown that pass it, and how many the view has there.
 */
export const filterPreviewOf = (
  views: ReadonlyArray<MergeRequestView>,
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
  draftOfNamed(MERGE_REQUEST_FILTER, made)

/** The draft of a new view or filter, from the list's controls of now. */
export const newDraft = (query: ListQuery): FilterDraft =>
  newFilterDraft(MERGE_REQUEST_FILTER, filterOfQuery(query))
