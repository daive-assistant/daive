import type { FilterDraft, FilterGroup } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { FilterDialog, type FilterWords } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { LinearMessages } from "../../messages.ts"
import {
  FIELD_TYPES,
  type FilterField,
  ISSUE_FILTER,
  type IssueView,
  type LinearView,
  printIssueFilter,
  type StateType,
} from "../../shared/index.ts"
import { issuesAtom, issuesKeyOf, removeViewAtom, saveViewAtom } from "../data/linear.ts"

/** How Linear's fields and their values are named in the editor. */
const useWords = (linearViews: ReadonlyArray<LinearView>): FilterWords => {
  const t = useT(LinearMessages)
  return {
    field: (field) => t(`filter.field.${field as FilterField}`),
    choice: (field, value) =>
      field === "state_type"
        ? t(`stateType.${value as StateType}`)
        : field === "priority"
          ? t(`priority.${value as "none" | "urgent" | "high" | "medium" | "low"}`)
          : t(`filter.choice.${value as "current" | "none"}`),
    placeholder: (field) => {
      if (field === "linear_view") return linearViews[0]?.id ?? ""
      const type = FIELD_TYPES[field as FilterField]
      return type === "label" || type === "person" || type === "number" || type === "contains"
        ? t(`filter.placeholder.${type}`)
        : ""
    },
  }
}

/** How many issues of the copy pass `filter`, counted by the server as the view would list them. */
const PreviewCount = ({ filter }: { readonly filter: FilterGroup }) => {
  const t = useT(LinearMessages)
  const page = useAtomValue(issuesAtom(issuesKeyOf("all", printIssueFilter(filter))))
  return AsyncResult.isSuccess(page)
    ? t("views.editor.preview", { count: page.value.total })
    : t("views.editor.previewLoading")
}

/**
 * The editor of a view of mine: the SDK's dialog on Linear's fields, its preview counted on the
 * copy by the server (the Linear views it follows included). Saved, it is a file of the project.
 */
export const ViewEditor = ({
  initial,
  suggestions,
  linearViews,
  onClose,
  onSaved,
  onDeleted,
}: {
  readonly initial: FilterDraft
  /** What the value field offers as I type, by field: the teams, states, labels, people read. */
  readonly suggestions: (field: string) => ReadonlyArray<string>
  readonly linearViews: ReadonlyArray<LinearView>
  readonly onClose: () => void
  readonly onSaved: (made: IssueView) => void
  readonly onDeleted: () => void
}) => {
  const t = useT(LinearMessages)
  const words = useWords(linearViews)
  const save = useAtomSet(saveViewAtom, { mode: "promiseExit" })
  const remove = useAtomSet(removeViewAtom, { mode: "promiseExit" })
  return (
    <FilterDialog<IssueView>
      what="view"
      grammar={ISSUE_FILTER}
      words={words}
      initial={initial}
      firstField="team"
      suggestions={(field) =>
        field === "linear_view" ? linearViews.map((one) => one.id) : suggestions(field)
      }
      description={t("views.editor.description")}
      namePlaceholder={t("views.editor.namePlaceholder")}
      textHelp={t("views.editor.textHelp")}
      empty={t("views.editor.empty")}
      preview={(filter) => (filter === null ? null : <PreviewCount filter={filter} />)}
      onSave={(payload) => save({ payload })}
      onSaved={onSaved}
      onDelete={(id) => remove({ payload: { id } })}
      onDeleted={onDeleted}
      onClose={onClose}
    />
  )
}
