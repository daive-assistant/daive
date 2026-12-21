import {
  type Anchor,
  type Annotation,
  type CheckoutDiff,
  FileAnchor,
  LinesAnchor,
  type NotePlacement,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Diff,
  type DiffRange,
  diffLineKey,
  parsePatch,
  SegmentedControl,
} from "@daive/sdk/ui"
import { useAtomSet } from "@effect/atom-react"
import { FileText, MessageSquarePlus, PencilLine, Trash2 } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { removeReviewNoteAtom } from "../data/reviews.ts"
import { ReviewsWebMessages } from "../messages.ts"
import { belowKeyOf, isGenerated, quotedOf } from "../model/reviewModel.ts"
import { NoteBox } from "./NoteBox.tsx"

type File = CheckoutDiff["files"][number]

/** A note of the draft and where it is now. */
export interface PlacedNote {
  readonly note: Annotation
  readonly place: NotePlacement
}

/** The box open on the page: a new note on lines or a file, or a note of the draft being edited. */
export type Editing =
  | {
      readonly kind: "new"
      readonly path: string
      readonly key: string | null
      readonly anchor: Anchor
      /** It opens on a suggested change of the lines. */
      readonly suggest?: boolean
    }
  | { readonly kind: "edit"; readonly id: string }

/** Diff lines are drawn up to this many, then "Show all". */
const MAX_LINES = 1500

const useTitleOf = () => {
  const t = useT(ReviewsWebMessages)
  return (anchor: Anchor): string =>
    anchor._tag !== "Lines"
      ? t("noteFile")
      : anchor.side === "old"
        ? t("noteRemoved", { start: anchor.start, end: anchor.end })
        : anchor.start === anchor.end
          ? t("noteLine", { line: anchor.start })
          : t("noteLines", { start: anchor.start, end: anchor.end })
}

/** A note of the draft as I wrote it, where its lines are now, and a way to edit or delete it. */
const NoteView = ({
  session,
  placed,
  onEdit,
  onChanged,
}: {
  readonly session: string
  readonly placed: PlacedNote
  readonly onEdit: () => void
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const titleOf = useTitleOf()
  const remove = useAtomSet(removeReviewNoteAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const { note, place } = placed
  return (
    <article className="flex max-w-2xl flex-col gap-1.5 rounded-md border border-default bg-raised px-3 py-2">
      <header className="flex items-center gap-2">
        <span className="flex-1 text-caption text-secondary">
          {note.follows === undefined
            ? titleOf(note.anchor)
            : `${t("again", { round: note.follows.round, n: note.follows.n })} · ${titleOf(note.anchor)}`}
        </span>
        <Button size="sm" variant="ghost" icon={PencilLine} onClick={onEdit}>
          {t("edit")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={Trash2}
          pending={pending}
          onClick={async () => {
            setPending(true)
            await remove({ payload: { session, note: note.id } })
            setPending(false)
            onChanged()
          }}
        >
          {t("delete")}
        </Button>
      </header>
      <p className="text-small whitespace-pre-wrap text-primary">{note.body}</p>
      {note.suggestion === null ? null : (
        <pre className="overflow-x-auto rounded-sm bg-sunken px-2 py-1 font-mono text-mono-sm text-primary">
          {note.suggestion === "" ? t("suggestDelete") : note.suggestion}
        </pre>
      )}
      {place._tag === "Changed" ? (
        <p className="text-caption text-warning">{t("linesChanged")}</p>
      ) : place._tag === "Gone" ? (
        <p className="text-caption text-warning">{t("linesGone")}</p>
      ) : null}
    </article>
  )
}

/**
 * One file of the changes, as I review it: its diff, where a line or a selection is commented,
 * the notes of the draft under their lines, those on the whole file (or whose lines the diff no
 * longer shows) above it. A generated file is folded until I open it.
 */
export const ReviewFile = ({
  session,
  file,
  notes,
  editing,
  onEditing,
  onChanged,
}: {
  readonly session: string
  readonly file: File
  readonly notes: ReadonlyArray<PlacedNote>
  readonly editing: Editing | null
  readonly onEditing: (editing: Editing | null) => void
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const titleOf = useTitleOf()
  const [mode, setMode] = useState<"unified" | "split">("unified")
  const [opened, setOpened] = useState(!isGenerated(file.path))
  const hunks = useMemo(() => (file.patch === null ? [] : parsePatch(file.patch)), [file.patch])
  const lines = useMemo(() => hunks.flatMap((hunk) => hunk.lines), [hunks])
  const drawn = useMemo(() => new Set(lines.flatMap((line) => diffLineKey(line) ?? [])), [lines])

  const saved = () => {
    onEditing(null)
    onChanged()
  }
  const box = (anchor: Anchor, note: Annotation | null, suggesting = false) => (
    <NoteBox
      key={note?.id ?? "new"}
      session={session}
      anchor={anchor}
      note={note}
      title={titleOf(anchor)}
      suggesting={suggesting}
      onClose={() => onEditing(null)}
      onSaved={saved}
    />
  )
  const shown = (placed: PlacedNote) =>
    editing?.kind === "edit" && editing.id === placed.note.id ? (
      box(placed.note.anchor, placed.note)
    ) : (
      <NoteView
        key={placed.note.id}
        session={session}
        placed={placed}
        onEdit={() => onEditing({ kind: "edit", id: placed.note.id })}
        onChanged={onChanged}
      />
    )

  // Under their lines, or above the diff: on the whole file, or on lines it does not show.
  const under = new Map<string, Array<ReactNode>>()
  const above: Array<ReactNode> = []
  for (const placed of notes) {
    const key = belowKeyOf(placed.note, placed.place)
    if (key !== null && opened && drawn.has(key)) {
      under.set(key, [...(under.get(key) ?? []), shown(placed)])
    } else above.push(shown(placed))
  }
  if (editing?.kind === "new" && editing.path === file.path) {
    if (editing.key !== null && drawn.has(editing.key)) {
      under.set(editing.key, [
        ...(under.get(editing.key) ?? []),
        box(editing.anchor, null, editing.suggest === true),
      ])
    } else above.push(box(editing.anchor, null, editing.suggest === true))
  }
  const below = new Map(
    [...under].map(([key, nodes]) => [key, <div className="flex flex-col gap-2">{nodes}</div>]),
  )

  const onComment = (range: DiffRange, intent?: "comment" | "suggest") => {
    const quoted = quotedOf(lines, range)
    if (quoted === null) return
    onEditing({
      kind: "new",
      path: file.path,
      key: `${range.side}:${range.end}`,
      suggest: intent === "suggest" && range.side === "new",
      anchor: new LinesAnchor({
        path: file.path,
        side: range.side,
        start: range.start,
        end: range.end,
        quote: quoted.quote,
        before: quoted.before,
        after: quoted.after,
      }),
    })
  }
  const commentFile = () =>
    onEditing({
      kind: "new",
      path: file.path,
      key: null,
      anchor: new FileAnchor({ path: file.path }),
    })
  const fileButton = (
    <Button size="sm" variant="ghost" icon={MessageSquarePlus} onClick={commentFile}>
      {t("commentFile")}
    </Button>
  )

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-3">
      {above.length === 0 ? null : <div className="flex flex-col gap-2">{above}</div>}
      {file.patch === null || hunks.length === 0 || !opened ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-default bg-raised p-4">
          <span className="flex items-center gap-2 font-mono text-mono-sm text-primary">
            <FileText aria-hidden className="size-4 text-tertiary" />
            {file.path}
          </span>
          <p className="text-small text-secondary">
            {!opened ? t("generated") : file.patch === null ? t("noPatch") : t("noLines")}
          </p>
          <div className="flex gap-2">
            {opened ? null : (
              <Button size="sm" onClick={() => setOpened(true)}>
                {t("showDiff")}
              </Button>
            )}
            {fileButton}
          </div>
        </div>
      ) : (
        <Diff
          hunks={hunks}
          path={file.path}
          numbered
          mode={mode}
          wrap
          maxLines={MAX_LINES}
          onComment={onComment}
          below={below}
          actions={
            <>
              {fileButton}
              <SegmentedControl
                size="sm"
                aria-label={t("title")}
                value={mode}
                onChange={setMode}
                options={[
                  { value: "unified", label: t("unified") },
                  { value: "split", label: t("split") },
                ]}
              />
            </>
          }
        />
      )}
    </div>
  )
}
