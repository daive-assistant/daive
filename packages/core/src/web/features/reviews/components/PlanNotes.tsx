import {
  type Annotation,
  BlockAnchor,
  blockAnchorFields,
  followBlock,
  type PlanReview,
  planBlocksOf,
  planPartsOf,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, Chip, Diff, diffHunks, IconButton } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { MessageSquarePlus, PencilLine, Trash2 } from "lucide-react"
import { useMemo, useState } from "react"
import { planKeyOf, planReviewAtom } from "../data/plans.ts"
import { removeReviewNoteAtom } from "../data/reviews.ts"
import { ReviewsWebMessages } from "../messages.ts"
import {
  notesByBlock,
  type PlacedPlanNote,
  type PlanVerdict,
  planVerdictOf,
} from "../model/planModel.ts"
import { noteIdOf } from "../model/reviewModel.ts"
import { makeOpenBox, NoteBox } from "./NoteBox.tsx"

/**
 * My notes on a plan Claude proposes, on its card (`PlanCard`): a note on a block of it, kept on
 * the server until "Keep planning" sends them all in its `Deny`, and, on the next plan of the
 * session, what changed since my notes and what became of each.
 */

/** My notes on the plan `request` of `session`; `null` while they load or when they cannot be read. */
export const usePlanReview = (session: string, request: string) => {
  const atom = planReviewAtom(planKeyOf(session, request))
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  return {
    review: AsyncResult.isSuccess(result) ? result.value : null,
    failed: AsyncResult.isFailure(result),
    refresh,
  }
}

/** A note of the plan's draft: what I wrote, and a way to edit or delete it. */
const BlockNote = ({
  session,
  placed,
  onEdit,
  onChanged,
}: {
  readonly session: string
  readonly placed: PlacedPlanNote
  readonly onEdit: () => void
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const remove = useAtomSet(removeReviewNoteAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const { note, place } = placed
  return (
    <article className="flex flex-col gap-1.5 rounded-md border border-default bg-raised px-3 py-2">
      <header className="flex items-center gap-2">
        <span className="flex-1 text-caption text-secondary">{t("noteBlock")}</span>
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
      {place._tag === "Gone" || place._tag === "Unread" ? (
        <>
          <p className="text-caption text-warning">{t("blockGone")}</p>
          <pre className="rounded-sm bg-sunken px-2 py-1 font-mono text-mono-sm whitespace-pre-wrap text-secondary">
            {note.anchor._tag === "Block" ? note.anchor.quote : ""}
          </pre>
        </>
      ) : null}
    </article>
  )
}

/** Which block a box is open on, its note's id, and the note it edits (none for a new one). */
interface Editing {
  readonly block: number
  readonly id: string
  readonly note: Annotation | null
}

/**
 * The body of a plan cut into blocks, each with its `+` (a note on it) and my notes under it; the
 * notes whose block is no longer there after the plan. Without a session (outside its page) or
 * while my notes cannot be read, the plan alone.
 */
export const PlanBlocks = ({
  session,
  request,
  body,
  review,
  onChanged,
}: {
  readonly session: string
  readonly request: string
  /** The plan's body, as its card shows it (`planPartsOf`). */
  readonly body: string
  readonly review: PlanReview | null
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const blocks = useMemo(() => planBlocksOf(body), [body])
  const { byBlock, gone } = useMemo(() => notesByBlock(review?.notes ?? []), [review])
  const [editing, setEditing] = useState<Editing | null>(null)
  const [open] = useState(makeOpenBox)
  const ready = review !== null && session !== ""
  const box = (block: number, id: string, note: Annotation | null) => (
    <NoteBox
      key={id}
      session={session}
      id={id}
      anchor={note?.anchor ?? new BlockAnchor(blockAnchorFields(request, blocks, block))}
      note={open.kept(id) ?? note}
      title={t("noteBlock")}
      box={open}
      onClose={() => {
        open.clear()
        setEditing(null)
        onChanged()
      }}
    />
  )
  // A new note, saved as I type, shows in its box until I close it.
  const isNewBox = (placed: PlacedPlanNote) =>
    editing !== null && editing.note === null && editing.id === placed.note.id
  return (
    <div className="flex max-h-[480px] flex-col gap-1 overflow-auto">
      {blocks.map((block, index) => {
        const notes = byBlock.get(index) ?? []
        return (
          <div key={index} className="group/block flex flex-col gap-1.5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Markdown source={block} variant="conversation" />
              </div>
              {notes.length === 0 ? null : (
                <Chip tone="info" title={t("blockNotes", { count: notes.length })}>
                  ●{notes.length}
                </Chip>
              )}
              {ready ? (
                <IconButton
                  icon={MessageSquarePlus}
                  size="sm"
                  label={t("commentBlock")}
                  className="opacity-0 group-hover/block:opacity-100 focus-visible:opacity-100"
                  onClick={() =>
                    setEditing({ block: index, id: noteIdOf(crypto.randomUUID()), note: null })
                  }
                />
              ) : null}
            </div>
            {notes.map((placed) =>
              isNewBox(placed) ? null : editing?.note?.id === placed.note.id ? (
                <div key={placed.note.id}>{box(index, placed.note.id, placed.note)}</div>
              ) : (
                <BlockNote
                  key={placed.note.id}
                  session={session}
                  placed={placed}
                  onEdit={() => setEditing({ block: index, id: placed.note.id, note: placed.note })}
                  onChanged={onChanged}
                />
              ),
            )}
            {editing !== null && editing.block === index && editing.note === null
              ? box(index, editing.id, null)
              : null}
          </div>
        )
      })}
      {gone.map((placed) =>
        isNewBox(placed) ? null : editing?.note?.id === placed.note.id ? (
          <div key={placed.note.id}>{box(-1, placed.note.id, placed.note)}</div>
        ) : (
          <BlockNote
            key={placed.note.id}
            session={session}
            placed={placed}
            onEdit={() => setEditing({ block: -1, id: placed.note.id, note: placed.note })}
            onChanged={onChanged}
          />
        ),
      )}
    </div>
  )
}

const VERDICT_TONES: Readonly<Record<PlanVerdict, "neutral" | "info" | "success" | "warning">> = {
  untouched: "neutral",
  changedAround: "info",
  changed: "success",
  removed: "warning",
}

/**
 * On the next plan of the session: what changed since my notes on the last one (the diff of the two
 * plans), and what became of the block of each note.
 */
export const PlanChanges = ({
  previous,
  body,
}: {
  readonly previous: NonNullable<PlanReview["previous"]>
  /** The body of the plan that waits now. */
  readonly body: string
}) => {
  const t = useT(ReviewsWebMessages)
  const before = planPartsOf(previous.plan).body
  const hunks = useMemo(() => diffHunks(before, body), [before, body])
  const blocks = useMemo(() => planBlocksOf(body), [body])
  return (
    <section
      aria-label={t("planChanges")}
      className="flex flex-col gap-2 rounded-lg border border-subtle bg-surface px-3 py-2"
    >
      <h4 className="text-caption font-medium text-secondary">
        {t("planChanges")} · {t("planRound", { round: previous.round.number })}
      </h4>
      <ul className="flex flex-col gap-1.5">
        {previous.round.notes.map((one) => {
          const anchor = one.from ?? one.note.anchor
          const verdict =
            anchor._tag === "Block" && one.from !== null
              ? planVerdictOf(followBlock(anchor, blocks))
              : "removed"
          const quote = one.note.anchor._tag === "Block" ? one.note.anchor.quote : ""
          return (
            <li key={one.n} className="flex flex-col gap-0.5 text-small">
              <span className="flex min-w-0 items-center gap-2">
                <span className="font-medium text-primary tabular-nums">#{one.n}</span>
                <span className="min-w-0 flex-1 truncate text-secondary">
                  {quote.split("\n")[0]}
                </span>
                <Chip tone={VERDICT_TONES[verdict]}>{t(`planVerdict.${verdict}`)}</Chip>
              </span>
              <span className="pl-6 whitespace-pre-wrap text-primary">{one.note.body}</span>
            </li>
          )
        })}
      </ul>
      {hunks.length === 0 ? (
        <p className="text-small text-secondary">{t("planSame")}</p>
      ) : (
        <Diff hunks={hunks} language="md" numbered={false} wrap />
      )}
    </section>
  )
}
