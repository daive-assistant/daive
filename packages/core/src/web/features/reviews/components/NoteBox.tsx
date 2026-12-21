import { type Anchor, Annotation, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Textarea } from "@daive/sdk/ui"
import { failureTextOf, useAutosave } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Replace, X } from "lucide-react"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { saveReviewNoteAtom } from "../data/reviews.ts"
import { ReviewsWebMessages } from "../messages.ts"

/**
 * What the page keeps of the open box, without drawing again as I type: the note as the box last
 * saved it (the box opens on it again when I come back to its file), and the box's flush, which
 * Send waits for.
 */
export interface OpenBox {
  /** The note `id` as its box last saved it; `undefined` before. */
  readonly kept: (id: string) => Annotation | undefined
  readonly keep: (note: Annotation) => void
  /** The open box gives its flush, and takes it back (`null`) when it goes. */
  readonly bind: (flush: (() => Promise<boolean>) | null) => void
  /** Writes what the open box still holds; `true` once nothing is left unsaved. */
  readonly flush: () => Promise<boolean>
  /** Forgets what the boxes saved: the draft on the server says it now. */
  readonly clear: () => void
}

/**
 * The page's `OpenBox`, made once. `born` hears of a note the first time a box saves it: the page
 * counts it before it reads the draft again.
 */
export const makeOpenBox = (born?: (note: Annotation) => void): OpenBox => {
  const notes = new Map<string, Annotation>()
  let flushOpen: (() => Promise<boolean>) | null = null
  return {
    kept: (id) => notes.get(id),
    keep: (note) => {
      const first = !notes.has(note.id)
      notes.set(note.id, note)
      if (first) born?.(note)
    },
    bind: (flush) => {
      flushOpen = flush
    },
    flush: () => (flushOpen === null ? Promise.resolve(true) : flushOpen()),
    clear: () => notes.clear(),
  }
}

/**
 * The box a note is written in, under its lines or on its file. What I type is saved in the
 * session's draft on the server a moment after I stop (`useAutosave`), and at once when I leave
 * the box, press `⌘↵` or `Esc`, or go to another file: a note I wrote is never lost. `⌘↵` and
 * `Esc` close the box once it is saved; a save that fails keeps the box open and says so. On lines
 * of the file as it is now, it may suggest a change: what replaces them, the quoted lines to start
 * from (empty deletes them).
 */
export const NoteBox = ({
  session,
  id,
  anchor,
  note,
  title,
  suggesting = false,
  box,
  onClose,
}: {
  readonly session: string
  /** The note's id: drawn when the box opened on new lines, or the note's being edited. */
  readonly id: string
  readonly anchor: Anchor
  /** The note as it is saved; none for a new one not saved yet. */
  readonly note: Annotation | null
  readonly title: string
  /** It opens on the suggested change (`s` on the lines). */
  readonly suggesting?: boolean
  readonly box: OpenBox
  /** Closes the box, its note saved. */
  readonly onClose: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const save = useAtomSet(saveReviewNoteAtom, { mode: "promiseExit" })
  const [body, setBody] = useState(note?.body ?? "")
  const canSuggest = anchor._tag === "Lines" && anchor.side === "new"
  const quoted = anchor._tag === "Lines" ? anchor.quote.join("\n") : ""
  const [suggestion, setSuggestion] = useState<string | null>(
    note?.suggestion ?? (suggesting && canSuggest ? quoted : null),
  )
  const [failed, setFailed] = useState<Text | null>(null)
  const [createdAt] = useState(() => note?.createdAt ?? Date.now())
  const blank = body.trim() === ""
  const offered = canSuggest ? suggestion : null
  // What the server holds of this note: written again only when what the box holds differs.
  const kept = useRef(note === null ? null : { body: note.body, suggestion: note.suggestion })
  const unsaved =
    !blank &&
    (kept.current === null ||
      kept.current.body !== body.trim() ||
      kept.current.suggestion !== offered)

  const write = async (): Promise<boolean> => {
    const text = body.trim()
    if (text === "") return true
    if (kept.current?.body === text && kept.current.suggestion === offered) return true
    const at = Date.now()
    const saved = new Annotation({
      id,
      anchor,
      body: text,
      suggestion: offered,
      ...(note?.follows === undefined ? {} : { follows: note.follows }),
      createdAt,
      updatedAt: at,
    })
    const failure = failureTextOf(await save({ payload: { session, note: saved } }))
    setFailed(failure)
    if (failure !== null) return false
    kept.current = { body: text, suggestion: offered }
    box.keep(saved)
    return true
  }
  const { state, flush } = useAutosave({
    key: JSON.stringify([body, offered]),
    dirty: unsaved,
    save: write,
    delay: 400,
  })
  useEffect(() => {
    box.bind(flush)
    return () => box.bind(null)
  }, [box, flush])

  const close = async () => {
    if (await flush()) onClose()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    // Its keys are its own: the diff's and the page's shortcuts do not see them.
    event.stopPropagation()
    if ((event.key === "Enter" && (event.metaKey || event.ctrlKey)) || event.key === "Escape") {
      event.preventDefault()
      void close()
    }
  }

  return (
    <div data-review-note={id} className="flex max-w-2xl flex-col gap-2">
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
        onBlur={() => void flush()}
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
          onBlur={() => void flush()}
        />
      )}
      {state === "failed" ? (
        <p role="alert" className="text-small text-danger">
          {t("notSaved")}.
          {failed === null ? null : (
            <>
              {" "}
              <TextView text={failed} />
            </>
          )}
        </p>
      ) : null}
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
        <Button size="sm" variant="ghost" onClick={() => void close()}>
          {t("close")}
        </Button>
        <Button
          size="sm"
          variant="primary"
          shortcut="Mod+Enter"
          showShortcut
          pending={state === "saving"}
          disabled={blank}
          onClick={() => void close()}
        >
          {t("saveNote")}
        </Button>
      </div>
    </div>
  )
}
