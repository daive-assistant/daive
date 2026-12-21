import type {
  NotePlacement,
  SessionReview as Review,
  ReviewNote,
  ReviewRound,
  Text,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Chip, Disclosure, Textarea, type Tone } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import type { LucideIcon } from "lucide-react"
import {
  Check,
  CheckCheck,
  Equal,
  EyeOff,
  Info,
  Minus,
  PencilLine,
  Replace,
  RotateCcw,
  TriangleAlert,
  Undo2,
} from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { settleReviewNoteAtom } from "../data/reviews.ts"
import { ReviewsWebMessages } from "../messages.ts"
import { isChangedVerdict, type Verdict, verdictOf, warningOf } from "../model/reviewModel.ts"

type Entry = Review["rounds"][number]

/** How a verdict is drawn: an icon and a word, a tone besides; never the color alone. */
const LOOKS: Readonly<Record<Verdict, { readonly icon: LucideIcon; readonly tone: Tone }>> = {
  applied: { icon: Replace, tone: "success" },
  changed: { icon: PencilLine, tone: "info" },
  changedAround: { icon: PencilLine, tone: "neutral" },
  untouched: { icon: Equal, tone: "neutral" },
  removed: { icon: Minus, tone: "neutral" },
  restored: { icon: RotateCcw, tone: "warning" },
  unread: { icon: EyeOff, tone: "neutral" },
}

/** Where a note is: its path, and the line it starts at now (or where I wrote it). */
const useWhereOf = () => {
  const t = useT(ReviewsWebMessages)
  return (note: ReviewNote, place: NotePlacement | null): string => {
    const { anchor } = note.note
    if (anchor._tag === "Block") return ""
    if (anchor._tag === "File") return anchor.path
    if (anchor.side === "old") return t("whereRemoved", { path: anchor.path, line: anchor.start })
    const line = place?._tag === "Here" || place?._tag === "Changed" ? place.start : anchor.start
    return t("whereLine", { path: anchor.path, line })
  }
}

/** A note of a round, what became of its lines, what Claude says of it, and my settling of it. */
const RoundNote = ({
  session,
  round,
  note,
  now,
  onSelect,
  onChanged,
}: {
  readonly session: string
  readonly round: ReviewRound
  readonly note: ReviewNote
  /** Where its lines are now and whether its file changed; none once I settled it. */
  readonly now: Entry["now"][string] | undefined
  readonly onSelect: (path: string) => void
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const whereOf = useWhereOf()
  const settle = useAtomSet(settleReviewNoteAtom, { mode: "promiseExit" })
  const [reopening, setReopening] = useState(false)
  const [reply, setReply] = useState("")
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState<Text | null>(null)
  const place = note.settled?.placement ?? now?.place ?? null
  const fileChanged = now?.fileChanged ?? null
  const verdict = place === null ? null : verdictOf(note, place, fileChanged)
  const warning = verdict === null ? null : warningOf(verdict, note.claim, fileChanged)
  const look = verdict === null ? null : LOOKS[verdict]
  const path = note.note.anchor._tag === "Block" ? null : note.note.anchor.path

  const act = async (state: "resolved" | "reopened" | "open", words?: string) => {
    if (pending) return
    setPending(true)
    const exit = await settle({
      payload: {
        session,
        round: round.id,
        n: note.n,
        state,
        ...(words === undefined ? {} : { reply: words }),
      },
    })
    setPending(false)
    const failure = failureTextOf(exit)
    setFailed(failure)
    if (failure === null) {
      setReopening(false)
      setReply("")
      onChanged()
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // While the focus is on the note (its path, its buttons), not in a box where I write.
    if (event.target instanceof HTMLTextAreaElement || note.settled !== null) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === "r") {
      event.preventDefault()
      void act("resolved")
    } else if (event.key === "o") {
      event.preventDefault()
      setReopening(true)
    }
  }

  const onReplyKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation()
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void act("reopened", reply)
    } else if (event.key === "Escape") {
      event.preventDefault()
      setReopening(false)
    }
  }

  const claim =
    note.claim === null
      ? t("claimNone")
      : note.claim.words === ""
        ? t(`claim.${note.claim.said}`)
        : t("claimWith", { claim: t(`claim.${note.claim.said}`), words: note.claim.words })

  return (
    <li
      aria-label={t("noteAt", { n: note.n, where: whereOf(note, place) })}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-1 rounded-md px-2 py-1.5 focus-within:bg-sunken"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          title={t("settleNote")}
          className="min-w-0 truncate font-mono text-mono-sm text-primary hover:underline"
          onClick={() => (path === null ? undefined : onSelect(path))}
        >
          {t("noteAt", { n: note.n, where: whereOf(note, place) })}
        </button>
        {verdict === null || look === null ? null : (
          <Chip icon={look.icon} tone={look.tone}>
            {t(`verdict.${verdict}`)}
          </Chip>
        )}
        <span className="min-w-0 flex-1 truncate text-small text-secondary" title={claim}>
          {claim}
        </span>
        {note.settled === null ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              icon={Check}
              shortcut="R"
              pending={pending && !reopening}
              onClick={() => void act("resolved")}
            >
              {t("resolve")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={RotateCcw}
              shortcut="O"
              onClick={() => setReopening(true)}
            >
              {t("reopen")}
            </Button>
          </>
        ) : (
          <>
            <Chip
              icon={note.settled.state === "resolved" ? Check : RotateCcw}
              tone={note.settled.state === "resolved" ? "success" : "info"}
            >
              {t(note.settled.state)}
            </Chip>
            <Button
              size="sm"
              variant="ghost"
              icon={Undo2}
              pending={pending}
              onClick={() => void act("open")}
            >
              {t("undo")}
            </Button>
          </>
        )}
      </div>
      {note.from === null ? (
        <p className="pl-4 text-caption text-secondary">{t("alreadyGone")}</p>
      ) : null}
      {place?._tag === "Changed" && note.from?._tag === "Lines" ? (
        <pre className="overflow-x-auto pl-4 font-mono text-mono-sm">
          <span className="block text-danger">
            {note.from.quote.map((line) => t("lineRemoved", { line })).join("\n")}
          </span>
          <span className="block text-success">
            {place.now.map((line) => t("lineAdded", { line })).join("\n")}
          </span>
        </pre>
      ) : null}
      {warning === null ? null : (
        <p
          className={
            warning === "unchangedFile"
              ? "flex items-center gap-1.5 pl-4 text-caption text-warning"
              : "flex items-center gap-1.5 pl-4 text-caption text-secondary"
          }
        >
          {warning === "unchangedFile" ? (
            <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
          ) : (
            <Info aria-hidden className="size-3.5 shrink-0" />
          )}
          {t(`warning.${warning}`)}
        </p>
      )}
      {reopening ? (
        <div className="flex max-w-2xl flex-col gap-2 pl-4">
          <Textarea
            autoFocus
            aria-label={t("reopenTitle", { round: round.number, n: note.n })}
            placeholder={t("reopenPlaceholder")}
            value={reply}
            maxLength={4000}
            autosize={{ minRows: 2, maxRows: 8 }}
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={onReplyKeyDown}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setReopening(false)}>
              {t("cancel")}
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={RotateCcw}
              shortcut="Mod+Enter"
              showShortcut
              pending={pending}
              onClick={() => void act("reopened", reply)}
            >
              {t("reopenSend")}
            </Button>
          </div>
        </div>
      ) : null}
      {failed === null ? null : (
        <p role="alert" className="pl-4 text-small text-danger">
          <TextView text={failed} />
        </p>
      )}
    </li>
  )
}

/** One round I sent: its notes, what became of each, and a way to resolve those that moved. */
const RoundView = ({
  session,
  entry,
  onSelect,
  onChanged,
}: {
  readonly session: string
  readonly entry: Entry
  readonly onSelect: (path: string) => void
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const settle = useAtomSet(settleReviewNoteAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const { round, now } = entry
  const open = round.notes.filter((one) => one.settled === null)
  const changed = open.filter((one) => {
    const at = now[String(one.n)]
    return at !== undefined && isChangedVerdict(verdictOf(one, at.place, at.fileChanged))
  })
  const head = [
    t("roundHead", { round: round.number, sent: round.sentAt }),
    round.answeredAt === null ? t("notAnswered") : t("answeredAt", { at: round.answeredAt }),
    open.length === 0
      ? t("allSettled")
      : t("openOf", { open: open.length, total: round.notes.length }),
  ].join(" · ")

  return (
    <div className="relative">
      {changed.length === 0 ? null : (
        <Button
          size="sm"
          variant="ghost"
          icon={CheckCheck}
          pending={pending}
          className="absolute top-0 right-0"
          onClick={async () => {
            setPending(true)
            for (const one of changed) {
              await settle({
                payload: { session, round: round.id, n: one.n, state: "resolved" },
              })
            }
            setPending(false)
            onChanged()
          }}
        >
          {t("resolveAllChanged")}
        </Button>
      )}
      <Disclosure title={head} defaultOpen={open.length > 0}>
        <ul className="flex flex-col gap-0.5 py-1">
          {round.notes.map((note) => (
            <RoundNote
              key={note.n}
              session={session}
              round={round}
              note={note}
              now={now[String(note.n)]}
              onSelect={onSelect}
              onChanged={onChanged}
            />
          ))}
        </ul>
      </Disclosure>
    </div>
  )
}

/**
 * The rounds I sent that Claude got, newest first, above the diff: for each note, what became of
 * its lines since Claude got it (the code's verdict) beside what Claude says of it, and a warning
 * when the two disagree. `r` resolves the focused note, `o` reopens it with a reply: a new note of
 * the draft that follows it, sent in the next round. A round all settled folds into one line.
 */
export const RoundPanel = ({
  session,
  entries,
  onSelect,
  onChanged,
}: {
  readonly session: string
  readonly entries: ReadonlyArray<Entry>
  readonly onSelect: (path: string) => void
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  if (entries.length === 0) return null
  return (
    <section
      aria-label={t("rounds")}
      className="flex max-h-[40%] shrink-0 flex-col gap-1 overflow-auto border-b border-subtle px-3 py-2"
    >
      {entries.map((entry) => (
        <RoundView
          key={entry.round.id}
          session={session}
          entry={entry}
          onSelect={onSelect}
          onChanged={onChanged}
        />
      ))}
    </section>
  )
}
