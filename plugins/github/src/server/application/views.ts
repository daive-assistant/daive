import { literal } from "@daive/sdk/contracts"
import {
  Crafts,
  type FileTooNew,
  filterCraft,
  makeNamedFilters,
  type NamedFilters,
  type PluginFiles,
  type ReadNamed,
} from "@daive/sdk/server"
import { Effect } from "effect"
import { GitHubMessages } from "../../messages.ts"
import { fieldsOfSubject, PULL_REQUEST_FILTER, subjectOf } from "../../shared/filter.ts"
import {
  CustomFilter,
  CustomView,
  MAX_CUSTOM_FILTERS,
  MAX_CUSTOM_VIEWS,
  type PullRequest,
  VIEW_IDS,
  type ViewInfo,
} from "../../shared/model.ts"
import { STAGE_TABLE } from "../domain/stages.ts"

/**
 * The views and the filters I make on pull requests: the SDK's named conditions
 * (`makeNamedFilters`) on GitHub's fields, each list in a file of the plugin's own.
 */

export type Views = NamedFilters<CustomView>
export type Filters = NamedFilters<CustomFilter>
export type ReadView = ReadNamed<CustomView>
export type ReadFilter = ReadNamed<CustomFilter>

/** A view I made, as the list shows it: every stage, the list shows those its rows are at. */
export const viewInfoOf = (view: CustomView): ViewInfo => ({
  id: view.id,
  // The name is mine: shown as I wrote it.
  label: literal(view.name),
  stages: STAGE_TABLE.map((row) => row.id),
  custom: true,
})

/** The ids of those of `made` that `pr`, at `stages`, passes. */
export const idsOf = (
  made: Views | Filters,
  pr: PullRequest,
  stages: ReadonlyArray<string>,
  me: string | null,
): ReadonlyArray<string> => made.idsOf(fieldsOfSubject(subjectOf(pr, stages)), me)

/** The views I made, in `views.json`. */
export const makeViews: Effect.Effect<Views, FileTooNew, PluginFiles> = makeNamedFilters({
  grammar: PULL_REQUEST_FILTER,
  file: "views.json",
  item: CustomView,
  prefix: "v",
  reserved: VIEW_IDS,
  max: MAX_CUSTOM_VIEWS,
  refused: {
    name: GitHubMessages.text("views.refused.name"),
    missing: GitHubMessages.text("views.refused.missing"),
    tooMany: GitHubMessages.text("views.refused.tooMany", { max: MAX_CUSTOM_VIEWS }),
  },
})

/** The filters I made, in `filters.json`. */
export const makeFilters: Effect.Effect<Filters, FileTooNew, PluginFiles> = makeNamedFilters({
  grammar: PULL_REQUEST_FILTER,
  file: "filters.json",
  item: CustomFilter,
  prefix: "f",
  max: MAX_CUSTOM_FILTERS,
  refused: {
    name: GitHubMessages.text("filters.refused.name"),
    missing: GitHubMessages.text("filters.refused.missing"),
    tooMany: GitHubMessages.text("filters.refused.tooMany", { max: MAX_CUSTOM_FILTERS }),
  },
})

/** My views and my filters, given to Dave, which saves them as the editor of the list does. */
export const registerCrafts = (made: { readonly views: Views; readonly filters: Filters }) =>
  Effect.gen(function* () {
    const crafts = yield* Crafts
    yield* crafts.register(
      filterCraft(made.views, {
        name: "view",
        description:
          "A list of pull requests under a name, beside the fixed ones: those that pass some conditions.",
        grammar: PULL_REQUEST_FILTER,
        route: (id) => `/p/github?view=${id}`,
      }),
    )
    yield* crafts.register(
      filterCraft(made.filters, {
        name: "filter",
        description:
          "Conditions on pull requests under a name: narrows any list, and an agent's recommendWhen names it to be offered first.",
        grammar: PULL_REQUEST_FILTER,
        route: () => "/p/github",
      }),
    )
  })
