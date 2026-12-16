import type { FilterGroup } from "@daive/sdk/contracts"
import { filterMatches, parseFilter, subjectOf } from "../../shared/filter.ts"
import { type MergeRequest, VIEW_IDS, type ViewId } from "../../shared/model.ts"
import { type StageSettings, stagesOf, viewOf } from "./stages.ts"

/**
 * The merge requests of a view or a filter of mine (pure): what the Merge requests page shows,
 * newest activity first. A view is a fixed one (`mine`, `toReview`) or one I made, by its id or its
 * name; a filter is one I saved (id or name) or the text of one (`label:backend AND NOT draft`).
 * Why not, in English, for whoever asked by name.
 */

export interface Named {
  readonly made: { readonly id: string; readonly name: string }
  readonly filter: FilterGroup
}

const byActivity = (a: MergeRequest, b: MergeRequest) => b.updatedAt.localeCompare(a.updatedAt)

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

const find = (named: ReadonlyArray<Named>, wanted: string) =>
  named.find((one) => one.made.id === wanted) ??
  named.find((one) => sameName(one.made.name, wanted))

export const followedOf = (input: {
  readonly mergeRequests: ReadonlyArray<MergeRequest>
  readonly me: string | null
  readonly stageSettings: StageSettings
  readonly views: ReadonlyArray<Named>
  readonly filters: ReadonlyArray<Named>
  readonly view: string | undefined
  readonly filter: string | undefined
}):
  | { readonly _tag: "Found"; readonly items: ReadonlyArray<MergeRequest> }
  | { readonly _tag: "Invalid"; readonly reason: string } => {
  const { me, stageSettings } = input
  const passes = (filter: FilterGroup) => (mr: MergeRequest) =>
    filterMatches(filter, subjectOf(mr, stagesOf(mr, stageSettings)), me)
  let items = input.mergeRequests
  if (input.view !== undefined) {
    const fixed = VIEW_IDS.find((id) => sameName(id, input.view ?? ""))
    if (fixed !== undefined) {
      items = items.filter((mr) => viewOf(mr) === (fixed satisfies ViewId))
    } else {
      const made = find(input.views, input.view)
      if (made === undefined) {
        const names = [...VIEW_IDS, ...input.views.map((one) => one.made.name)]
        return {
          _tag: "Invalid",
          reason: `No view is called ${input.view}. The views: ${names.join(", ")}.`,
        }
      }
      items = items.filter(passes(made.filter))
    }
  }
  if (input.filter !== undefined) {
    const saved = find(input.filters, input.filter)
    if (saved !== undefined) {
      items = items.filter(passes(saved.filter))
    } else {
      const parsed = parseFilter(input.filter)
      if (parsed._tag === "Error") {
        const names = input.filters.map((one) => one.made.name)
        return {
          _tag: "Invalid",
          reason: `"${input.filter}" is neither a saved filter${
            names.length === 0 ? "" : ` (${names.join(", ")})`
          } nor a filter Daive can read (near character ${parsed.error.at + 1}); e.g. label:backend AND NOT draft.`,
        }
      }
      items = items.filter(passes(parsed.filter))
    }
  }
  return { _tag: "Found", items: [...items].sort(byActivity) }
}
