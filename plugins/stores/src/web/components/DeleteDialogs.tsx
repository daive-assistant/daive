import { TextView, useT } from "@daive/sdk/i18n/react"
import { ConfirmDialog } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { StoresMessages } from "../../messages.ts"
import type { StoreEntry } from "../../shared/rpcs.ts"
import { titleOf } from "../../shared/store.ts"
import { deleteItemsAtom, deleteStoreAtom } from "../data/atoms.ts"

/** « Delete the store »: its file, and every item it holds. */
export const DeleteStore = ({
  entry,
  onClose,
  onDeleted,
}: {
  readonly entry: StoreEntry | null
  readonly onClose: () => void
  readonly onDeleted?: () => void
}) => {
  const t = useT(StoresMessages)
  const remove = useAtomSet(deleteStoreAtom, { mode: "promiseExit" })
  return (
    <ConfirmDialog
      open={entry !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      tone="danger"
      title={t("delete.store", { name: entry === null ? "" : titleOf(entry.name, entry.document) })}
      body={t("delete.storeBody", { n: entry?.count ?? 0 })}
      confirmLabel={t("delete.storeConfirm")}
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

/** The items to delete, and what one of them is called when it is alone. */
export interface Doomed {
  readonly ids: ReadonlyArray<string>
  readonly title: string
}

/** Asks me, then deletes items of `store`, for good. */
export const DeleteItems = ({
  store,
  doomed,
  onClose,
  onDeleted,
}: {
  readonly store: string
  readonly doomed: Doomed | null
  readonly onClose: () => void
  readonly onDeleted?: () => void
}) => {
  const t = useT(StoresMessages)
  const remove = useAtomSet(deleteItemsAtom, { mode: "promiseExit" })
  const n = doomed?.ids.length ?? 0
  return (
    <ConfirmDialog
      open={doomed !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      tone="danger"
      title={n === 1 ? t("delete.item", { name: doomed?.title ?? "" }) : t("delete.items", { n })}
      body={t("delete.itemsBody")}
      confirmLabel={t("delete.confirm")}
      describeError={(error) =>
        Cause.isCause(error) ? <TextView text={causeTextOf(error)} /> : t("delete.failed")
      }
      onConfirm={async () => {
        if (doomed === null) return
        const exit = await remove({ payload: { store, ids: doomed.ids } })
        if (Exit.isFailure(exit)) throw exit.cause
        onDeleted?.()
      }}
    />
  )
}
