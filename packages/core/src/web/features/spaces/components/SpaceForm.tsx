import type { Space, SpaceDraft, Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Dialog, GroupLabel } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import { saveSpaceAtom, spaceFormAtom, spacesAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { draftOf, nameOf } from "../model/follows.ts"
import { FollowPicker } from "./FollowPicker.tsx"
import { useSpacePreview } from "./SpacePreviewPanel.tsx"
import { SpaceWords } from "./SpaceWizard.tsx"

/** One of my spaces, edited: what it follows and what it is about, in one box. */
const Form = ({ space, onClose }: { readonly space: Space; readonly onClose: () => void }) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const save = useAtomSet(saveSpaceAtom, { mode: "promiseExit" })
  const [initial] = useState(() => draftOf(space))
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<Text | null>(null)
  const { preview } = useSpacePreview(draft.follows)
  const change = (part: Partial<SpaceDraft>) => {
    setRefused(null)
    setDraft((before) => ({ ...before, ...part }))
  }
  const name = nameOf(draft)
  const missing =
    draft.follows.length === 0 ? t("form.needsFollow") : name === "" ? t("form.needsName") : null
  const submit = async () => {
    if (missing !== null || busy) return
    setBusy(true)
    const exit = await save({ payload: { id: space.id, draft: { ...draft, name } } })
    setBusy(false)
    if (Exit.isFailure(exit)) setRefused(failureTextOf(exit))
    else onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("form.editTitle")}
      description={t("form.description")}
      dirty={JSON.stringify(draft) !== JSON.stringify(initial)}
      footerStatus={
        refused !== null ? (
          <span role="alert" className="text-danger">
            {text(refused)}
          </span>
        ) : (
          (missing ?? undefined)
        )
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={missing !== null || busy}
            onClick={() => void submit()}
          >
            {t("form.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-3">
          <GroupLabel as="h3">{t("form.follows")}</GroupLabel>
          <FollowPicker
            follows={draft.follows}
            onChange={(follows) => change({ follows })}
            preview={preview}
          />
        </section>
        <SpaceWords
          name={draft.name}
          note={draft.note}
          fallback={nameOf({ ...draft, name: "" })}
          onChange={change}
        />
      </div>
    </Dialog>
  )
}

/** The form of a space, wherever it is asked from: mounted once, in the bar of the Focus mode. */
export const SpaceFormHost = () => {
  const [asked, setAsked] = useAtom(spaceFormAtom)
  const spaces = useAtomValue(spacesAtom)
  const held = AsyncResult.isSuccess(spaces)
    ? spaces.value.find(({ space }) => space.id === asked)?.space
    : undefined
  return held === undefined ? null : (
    <Form key={held.id} space={held} onClose={() => setAsked(null)} />
  )
}
