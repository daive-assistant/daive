import { TextView, useT } from "@daive/sdk/i18n/react"
import { ConfirmDialog } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { PagesMessages } from "../../messages.ts"
import { titleOf } from "../../shared/page.ts"
import type { PageEntry } from "../../shared/rpcs.ts"
import { deletePageAtom } from "../data/atoms.ts"

/** « Delete the page »: its file alone goes, its template and its script stay. */
export const DeletePage = ({
  entry,
  onClose,
  onDeleted,
}: {
  readonly entry: PageEntry | null
  readonly onClose: () => void
  readonly onDeleted?: () => void
}) => {
  const t = useT(PagesMessages)
  const remove = useAtomSet(deletePageAtom, { mode: "promiseExit" })
  return (
    <ConfirmDialog
      open={entry !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      tone="danger"
      title={t("delete.title", {
        name: entry === null ? "" : titleOf(entry.name, entry.document),
      })}
      body={t("delete.body")}
      confirmLabel={t("delete.confirm")}
      describeError={(error) =>
        Cause.isCause(error) ? <TextView text={causeTextOf(error)} /> : t("delete.failed")
      }
      onConfirm={async () => {
        if (entry === null) return
        const exit = await remove({ payload: { name: entry.name, base: entry.digest } })
        if (Exit.isFailure(exit)) throw exit.cause
        onDeleted?.()
      }}
    />
  )
}
