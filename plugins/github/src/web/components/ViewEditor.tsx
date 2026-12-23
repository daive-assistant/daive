import type { FilterDraft } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { FilterDialog, type FilterWords } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { GitHubMessages } from "../../messages.ts"
import { FIELD_TYPES, type FilterField, PULL_REQUEST_FILTER } from "../../shared/filter.ts"
import type {
  ChecksStatus,
  CustomFilter,
  CustomView,
  PullRequestItem,
  PullRequestView,
  StageId,
} from "../../shared/model.ts"
import { deleteFilterAtom, deleteViewAtom, saveFilterAtom, saveViewAtom } from "../data/github.ts"
import { filterOptionsOf, type ListQuery } from "../model/list.ts"
import { filterPreviewOf, previewCount } from "../model/views.ts"

/** How GitHub's fields and their values are named in the editor. */
const useWords = (): FilterWords => {
  const t = useT(GitHubMessages)
  return {
    field: (field) => t(`filter.field.${field as FilterField}`),
    choice: (field, value) =>
      field === "checks" ? t(`checks.${value as ChecksStatus}`) : t(`stage.${value as StageId}`),
    placeholder: (field) => {
      const type = FIELD_TYPES[field as FilterField]
      return type === "flag" || type === "choice" ? "" : t(`filter.placeholder.${type}`)
    },
  }
}

/**
 * What the list already read, offered as I type a repository, a person or a label: from every view,
 * a choice never vanishes.
 */
const useSuggestions = (views: ReadonlyArray<PullRequestView>) => {
  const options = filterOptionsOf(views, { view: "", stage: null })
  const people = [
    ...new Set(
      [...options.author, ...options.reviewer, ...options.assignee].map((one) => one.value),
    ),
  ]
  return (field: string): ReadonlyArray<string> => {
    switch (FIELD_TYPES[field as FilterField]) {
      case "path":
        return options.repository.map((one) => one.value)
      case "person":
        return people
      case "label":
        return options.labels.map((one) => one.value)
      default:
        return []
    }
  }
}

/**
 * The editor of a view I make (it lists the synced pull requests that pass its conditions) or of
 * a filter ("Advanced filters": the same conditions, applied to whichever view shows): the SDK's
 * dialog with GitHub's fields, its preview counted on the synced pull requests, exactly.
 */
export const ViewEditor = ({
  what,
  initial,
  views,
  synced,
  query,
  me,
  onClose,
  onSaved,
  onDeleted,
}: {
  readonly what: "view" | "filter"
  readonly initial: FilterDraft
  readonly views: ReadonlyArray<PullRequestView>
  /** Every synced pull request: a view's preview counts among them. */
  readonly synced: ReadonlyArray<PullRequestItem>
  /** The view and the stage shown: a filter's preview counts in them. */
  readonly query: Pick<ListQuery, "view" | "stage">
  readonly me: string | null
  readonly onClose: () => void
  readonly onSaved: (made: CustomView | CustomFilter) => void
  readonly onDeleted: () => void
}) => {
  const t = useT(GitHubMessages)
  const words = useWords()
  const suggestions = useSuggestions(views)
  const saveView = useAtomSet(saveViewAtom, { mode: "promiseExit" })
  const deleteView = useAtomSet(deleteViewAtom, { mode: "promiseExit" })
  const saveFilter = useAtomSet(saveFilterAtom, { mode: "promiseExit" })
  const deleteFilter = useAtomSet(deleteFilterAtom, { mode: "promiseExit" })
  const view = what === "view"
  return (
    <FilterDialog<CustomView | CustomFilter>
      what={what}
      grammar={PULL_REQUEST_FILTER}
      words={words}
      initial={initial}
      firstField="label"
      suggestions={suggestions}
      description={t(view ? "views.editor.description" : "filters.editor.description")}
      namePlaceholder={t(view ? "views.editor.namePlaceholder" : "filters.editor.namePlaceholder")}
      textHelp={t("editor.textHelp")}
      empty={t(view ? "views.editor.empty" : "filters.editor.empty")}
      preview={(filter) => {
        if (filter === null) return null
        if (view) return t("views.editor.preview", { count: previewCount(synced, filter, me) })
        return t("filters.editor.preview", filterPreviewOf(views, query, filter, me))
      }}
      previewHelp={view ? t("views.editor.previewHelp") : undefined}
      onSave={(payload) => (view ? saveView({ payload }) : saveFilter({ payload }))}
      onSaved={onSaved}
      onDelete={(id) =>
        view ? deleteView({ payload: { id } }) : deleteFilter({ payload: { id } })
      }
      onDeleted={onDeleted}
      onClose={onClose}
    />
  )
}
