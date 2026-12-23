import type { Space, Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { ConfirmDialog, IconButton, Menu, toast } from "@daive/sdk/ui"
import { failureTextOf, navigate } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Archive, ArchiveRestore, Ellipsis, Pencil, Trash2 } from "lucide-react"
import { useState } from "react"
import { parkSpaceAtom, removeSpaceAtom, spaceFormAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { FOCUS } from "../model/mode.ts"

/** What I do with a space itself: edit it, put it aside or bring it back, remove it (asked first). */
export const SpaceMenu = ({
  space,
  leaves,
}: {
  readonly space: Space
  /** Shown on the space's own page: put aside or removed, it leads back to them all. */
  readonly leaves: boolean
}) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const openForm = useAtomSet(spaceFormAtom)
  const park = useAtomSet(parkSpaceAtom, { mode: "promiseExit" })
  const remove = useAtomSet(removeSpaceAtom, { mode: "promiseExit" })
  const [removing, setRemoving] = useState(false)
  const done = (failure: Text | null) => {
    if (failure !== null) toast({ tone: "danger", title: text(failure) })
    else if (leaves) navigate(FOCUS)
  }
  return (
    <>
      <Menu
        align="end"
        trigger={<IconButton size="sm" icon={Ellipsis} label={t("menu")} />}
        items={[
          {
            key: "edit",
            icon: Pencil,
            label: t("edit"),
            onSelect: () => openForm({ id: space.id }),
          },
          {
            key: "park",
            icon: space.parked ? ArchiveRestore : Archive,
            label: t(space.parked ? "bringBack" : "park"),
            onSelect: () =>
              void park({ payload: { id: space.id, parked: !space.parked } }).then((exit) =>
                done(failureTextOf(exit)),
              ),
          },
          { type: "separator", key: "line" },
          {
            key: "remove",
            icon: Trash2,
            tone: "danger",
            label: t("remove"),
            onSelect: () => setRemoving(true),
          },
        ]}
      />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        tone="danger"
        title={t("remove.title", { name: space.name })}
        body={t("remove.body")}
        confirmLabel={t("remove.confirm")}
        onConfirm={async () => done(failureTextOf(await remove({ payload: { id: space.id } })))}
      />
    </>
  )
}
