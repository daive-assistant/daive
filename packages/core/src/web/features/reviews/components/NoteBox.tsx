import { type Anchor, Annotation, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Textarea } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { type KeyboardEvent, useState } from "react"
import { saveReviewNoteAtom } from "../data/reviews.ts"
import { ReviewsWebMessages } from "../messages.ts"
import { noteIdOf } from "../model/reviewModel.ts"

/**
 * The box a note is written in, under its lines or on its file: kept here until I save it (`⌘↵`),
 * then in the session's draft on the server. `Esc` leaves it as it was. A save that fails keeps
 * the text and says so.
 */
export const NoteBox = ({
  session,
  anchor,
  note,
  title,
  onClose,
  onSaved,
}: {
  readonly session: string
  readonly anchor: Anchor
  /** The note being edited; none for a new one. */
  readonly note: Annotation | null
  readonly title: string
  readonly onClose: () => void
  readonly onSaved: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const save = useAtomSet(saveReviewNoteAtom, { mode: "promiseExit" })
  const [body, setBody] = useState(note?.body ?? "")
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState<Text | null>(null)
  const blank = body.trim() === ""

  const submit = async () => {
    if (blank || pending) return
    setPending(true)
    const at = Date.now()
    const exit = await save({
      payload: {
        session,
        note: new Annotation({
          id: note?.id ?? noteIdOf(crypto.randomUUID()),
          anchor,
          body: body.trim(),
          suggestion: note?.suggestion ?? null,
          ...(note?.follows === undefined ? {} : { follows: note.follows }),
          createdAt: note?.createdAt ?? at,
          updatedAt: at,
        }),
      },
    })
    setPending(false)
    const failure = failureTextOf(exit)
    setFailed(failure)
    if (failure === null) onSaved()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Its keys are its own: the diff's and the page's shortcuts do not see them.
    event.stopPropagation()
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void submit()
    } else if (event.key === "Escape") {
      event.preventDefault()
      onClose()
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-2">
      <span className="text-caption text-secondary">{title}</span>
      <Textarea
        autoFocus
        aria-label={title}
        placeholder={t("placeholder")}
        value={body}
        maxLength={4000}
        autosize={{ minRows: 3, maxRows: 12 }}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {failed === null ? null : (
        <p role="alert" className="text-small text-danger">
          {t("notSaved")}. <TextView text={failed} />
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button
          size="sm"
          variant="primary"
          shortcut="Mod+Enter"
          showShortcut
          pending={pending}
          disabled={blank}
          onClick={() => void submit()}
        >
          {t("saveNote")}
        </Button>
      </div>
    </div>
  )
}
