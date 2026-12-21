import { type Anchor, Annotation, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Textarea } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Replace, X } from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { saveReviewNoteAtom } from "../data/reviews.ts"
import { ReviewsWebMessages } from "../messages.ts"
import { noteIdOf } from "../model/reviewModel.ts"

/**
 * The box a note is written in, under its lines or on its file: kept here until I save it (`⌘↵`),
 * then in the session's draft on the server. `Esc` leaves it as it was. A save that fails keeps
 * the text and says so. On lines of the file as it is now, it may suggest a change: what replaces
 * them, the quoted lines to start from (empty deletes them).
 */
export const NoteBox = ({
  session,
  anchor,
  note,
  title,
  suggesting = false,
  onClose,
  onSaved,
}: {
  readonly session: string
  readonly anchor: Anchor
  /** The note being edited; none for a new one. */
  readonly note: Annotation | null
  readonly title: string
  /** It opens on the suggested change (`s` on the lines). */
  readonly suggesting?: boolean
  readonly onClose: () => void
  readonly onSaved: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const save = useAtomSet(saveReviewNoteAtom, { mode: "promiseExit" })
  const [body, setBody] = useState(note?.body ?? "")
  const canSuggest = anchor._tag === "Lines" && anchor.side === "new"
  const quoted = anchor._tag === "Lines" ? anchor.quote.join("\n") : ""
  const [suggestion, setSuggestion] = useState<string | null>(
    note?.suggestion ?? (suggesting && canSuggest ? quoted : null),
  )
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
          suggestion: canSuggest ? suggestion : null,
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

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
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
      {suggestion === null ? null : (
        <Textarea
          aria-label={t("suggested")}
          placeholder={t("suggestHint")}
          title={t("suggestHint")}
          className="font-mono text-mono-sm"
          value={suggestion}
          maxLength={8000}
          autosize={{ minRows: 2, maxRows: 16 }}
          onChange={(event) => setSuggestion(event.target.value)}
          onKeyDown={onKeyDown}
        />
      )}
      {failed === null ? null : (
        <p role="alert" className="text-small text-danger">
          {t("notSaved")}. <TextView text={failed} />
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        {canSuggest ? (
          <Button
            size="sm"
            variant="ghost"
            icon={suggestion === null ? Replace : X}
            className="mr-auto"
            onClick={() => setSuggestion(suggestion === null ? quoted : null)}
          >
            {suggestion === null ? t("suggest") : t("noSuggestion")}
          </Button>
        ) : null}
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
