import { useT } from "@daive/sdk/i18n/react"
import { Button, ErrorState, PreferenceCard, PreferenceRow, Skeleton } from "@daive/sdk/ui"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, CircleSlash } from "lucide-react"
import { VsCodeMessages } from "../../messages.ts"
import type { EditorsState } from "../../shared/index.ts"
import { checkEditorsAtom, editorsAtom } from "../data/editors.ts"

/** « My VS Code »: the editor found, or none and what was looked for, with « Check again ». */
const MineRow = ({ state }: { readonly state: EditorsState }) => {
  const t = useT(VsCodeMessages)
  const check = useAtomSet(checkEditorsAtom)
  const again = (
    <Button variant="secondary" size="sm" onClick={() => check({ payload: undefined })}>
      {t("settings.checkAgain")}
    </Button>
  )
  if (state.mine === null) {
    return (
      <PreferenceRow
        title={t("settings.mine")}
        description={
          <span className="inline-flex items-center gap-1.5">
            <CircleSlash aria-hidden className="size-3.5 shrink-0" />
            {t("settings.none")}
          </span>
        }
        note={
          <span className="text-secondary">
            {t("settings.lookedFor", { programs: state.looked.join(", ") })}
          </span>
        }
        control={again}
      />
    )
  }
  return (
    <PreferenceRow
      title={t("settings.mine")}
      description={
        <span className="inline-flex items-center gap-1.5">
          <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
          {t("settings.found", {
            name: state.mine.name,
            version: state.mine.version ?? "",
            program: state.mine.program,
          })}
        </span>
      }
      control={again}
    />
  )
}

/** Settings › Plugins › VS Code, under the setting `where`: the editors of this machine. */
export const EditorsSettings = () => {
  const t = useT(VsCodeMessages)
  const editors = useAtomValue(editorsAtom)
  const check = useAtomSet(checkEditorsAtom)
  if (AsyncResult.isSuccess(editors)) {
    return (
      <PreferenceCard>
        <MineRow state={editors.value} />
      </PreferenceCard>
    )
  }
  if (AsyncResult.isFailure(editors)) {
    return (
      <ErrorState
        size="section"
        title={t("settings.unreadable")}
        onRetry={() => check({ payload: undefined })}
      />
    )
  }
  return (
    <PreferenceCard>
      <div aria-busy className="flex flex-col gap-2 px-4 py-3.5">
        <span className="sr-only">{t("settings.loading")}</span>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-64" />
      </div>
    </PreferenceCard>
  )
}
