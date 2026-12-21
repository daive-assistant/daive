import type { Annotation, SessionReview as Review, ReviewBase, Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  Chip,
  CountBadge,
  EmptyState,
  IconButton,
  SegmentedControl,
  SkeletonText,
  Textarea,
  TwoStepButton,
} from "@daive/sdk/ui"
import { failureTextOf, loadableOf, useShortcut } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, Eye, RefreshCw, Send, Trash2 } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { ChangesPanes } from "../../workspaces/index.ts"
import {
  discardReviewAtom,
  markReviewSeenAtom,
  restoreReviewRoundAtom,
  reviewKeyOf,
  saveReviewSummaryAtom,
  sendReviewAtom,
  sessionReviewAtom,
} from "../data/reviews.ts"
import { ReviewsWebMessages } from "../messages.ts"
import { filesOf, notePathOf, notesByPath, notesInOrder, stepNote } from "../model/reviewModel.ts"
import { makeOpenBox } from "./NoteBox.tsx"
import { type Editing, ReviewFile } from "./ReviewFile.tsx"
import { RoundPanel } from "./RoundPanel.tsx"

type Round = Review["rounds"][number]

/** A round that never reached the conversation: its notes can go back in the draft. */
const LostRound = ({
  session,
  entry,
  onChanged,
}: {
  readonly session: string
  readonly entry: Round
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const restore = useAtomSet(restoreReviewRoundAtom, { mode: "promiseExit" })
  const [failed, setFailed] = useState<Text | null>(null)
  const { round } = entry
  return (
    <Banner
      tone="warning"
      actions={
        <Button
          size="sm"
          onClick={async () => {
            const failure = failureTextOf(await restore({ payload: { session, round: round.id } }))
            setFailed(failure)
            if (failure === null) onChanged()
          }}
        >
          {t("putBack")}
        </Button>
      }
    >
      {t("notDelivered")}.{" "}
      {t("roundLine", {
        round: round.number,
        notes: round.notes.length,
        files: filesOf(round.notes.map((one) => one.note)),
      })}
      {failed === null ? null : (
        <>
          {" "}
          <TextView text={failed} />
        </>
      )}
    </Banner>
  )
}

/**
 * A review sent with others (a run's, one per folder): its bar keeps the overall note and Discard,
 * and tells the page what it would send; the page's one button sends them all.
 */
export interface JointReview {
  /** What this session's review would send now; `null` once it is no longer shown. */
  readonly report: (session: string, entry: JointEntry | null) => void
}

/** One review among those a page sends together. */
export interface JointEntry {
  /** It has notes or an overall note. */
  readonly ready: boolean
  /** Keeps the overall note, then sends what the page shows: the refusal, or `null`. */
  readonly send: () => Promise<Text | null>
}

/** The overall note, the counts, Discard and Send: what leaves in one message. */
const ReviewBar = ({
  session,
  review,
  working,
  born,
  flushOpen,
  onChanged,
  onSent,
  joint,
}: {
  readonly session: string
  readonly review: Review
  readonly working: boolean
  /** Notes a box saved that the review read last does not hold yet. */
  readonly born: ReadonlyArray<Annotation>
  /** Writes the note of the open box; `true` once nothing is left unsaved. */
  readonly flushOpen: () => Promise<boolean>
  readonly onChanged: () => void
  readonly onSent: () => void
  readonly joint: JointReview | undefined
}) => {
  const t = useT(ReviewsWebMessages)
  const saveSummary = useAtomSet(saveReviewSummaryAtom, { mode: "promiseExit" })
  const discard = useAtomSet(discardReviewAtom, { mode: "promiseExit" })
  const send = useAtomSet(sendReviewAtom, { mode: "promiseExit" })
  const saved = review.draft.summary
  const [summary, setSummary] = useState(saved)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState<Text | null>(null)
  // What the server keeps comes back when it changes there (a round put back, a discard).
  const last = useRef(saved)
  useEffect(() => {
    if (saved !== last.current) {
      last.current = saved
      setSummary(saved)
    }
  }, [saved])

  const drafted = useMemo(() => {
    const known = review.draft.notes.map((one) => one.note)
    const ids = new Set(known.map((note) => note.id))
    return [...known, ...born.filter((note) => !ids.has(note.id))]
  }, [review, born])
  const notes = drafted.length
  const blank = notes === 0 && summary.trim() === ""

  const keepSummary = async () => {
    if (summary === last.current) return null
    const failure = failureTextOf(await saveSummary({ payload: { session, text: summary } }))
    if (failure === null) last.current = summary
    return failure
  }

  /**
   * Keeps the note being written and the overall note, then sends what shows; says the refusal
   * here, and gives it back.
   */
  const sendNow = async (): Promise<Text | null> => {
    const failure = !(await flushOpen())
      ? ReviewsWebMessages.text("notSaved")
      : ((await keepSummary()) ??
        failureTextOf(
          await send({
            payload: {
              session,
              base: review.base.used === "seen" ? "seen" : "all",
              tree: review.tree,
            },
          }),
        ))
    setFailed(failure)
    if (failure === null) {
      last.current = ""
      setSummary("")
      onSent()
    }
    onChanged()
    return failure
  }

  const submit = async () => {
    if (blank || pending) return
    setPending(true)
    await sendNow()
    setPending(false)
  }

  // Sent with others: the page sends it, with the latest of what shows here.
  const report = joint?.report
  // `sendNow` is new each render: it is given again whenever what it reads changes.
  useEffect(() => {
    report?.(session, { ready: !blank, send: sendNow })
  }, [report, session, blank, summary, review])
  useEffect(
    () => (report === undefined ? undefined : () => report(session, null)),
    [report, session],
  )

  useShortcut(
    {
      id: "reviews.send",
      keys: joint === undefined ? ["mod+shift+enter"] : [],
      scope: "target",
      group: ReviewsWebMessages.text("title"),
      label: ReviewsWebMessages.text("send"),
      run: () => void submit(),
    },
    [summary, review, pending, joint],
  )

  return (
    <div className="flex shrink-0 flex-col gap-2 border-t border-subtle bg-sunken px-3 py-2">
      <Textarea
        aria-label={t("summary")}
        placeholder={t("summary")}
        value={summary}
        maxLength={4000}
        autosize={{ minRows: 1, maxRows: 6 }}
        onChange={(event) => setSummary(event.target.value)}
        onBlur={async () => setFailed(await keepSummary())}
      />
      {failed === null ? null : (
        <p role="alert" className="text-small text-danger">
          <TextView text={failed} />
        </p>
      )}
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-small text-secondary">
          {t("notesOnFiles", { notes, files: filesOf(drafted) })}
          {working ? ` · ${t("queueHint")}` : ""}
        </span>
        <TwoStepButton
          size="sm"
          icon={Trash2}
          label={t("discard")}
          confirmLabel={t("discardConfirm", { count: notes })}
          disabledReason={blank ? t("nothingYet") : undefined}
          onConfirm={async () => {
            setFailed(failureTextOf(await discard({ payload: { session } })))
            onChanged()
          }}
        />
        {joint === undefined ? (
          <Button
            size="sm"
            variant="primary"
            icon={Send}
            shortcut="Mod+Shift+Enter"
            showShortcut
            pending={pending}
            disabledReason={blank ? t("nothingYet") : undefined}
            onClick={() => void submit()}
          >
            {working ? t("queue") : t("send")}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/** Mark as seen: what shows now becomes my last look. */
const MarkSeen = ({
  session,
  tree,
  onChanged,
}: {
  readonly session: string
  readonly tree: string | null
  readonly onChanged: () => void
}) => {
  const t = useT(ReviewsWebMessages)
  const mark = useAtomSet(markReviewSeenAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState<Text | null>(null)
  return (
    <>
      {failed === null ? null : (
        <span role="alert" className="min-w-0 truncate text-caption text-danger">
          <TextView text={failed} />
        </span>
      )}
      <Button
        size="sm"
        icon={Eye}
        pending={pending}
        disabledReason={tree === null ? t("baseUnreadable") : undefined}
        title={t("markSeenHint")}
        onClick={async () => {
          if (tree === null) return
          setPending(true)
          const failure = failureTextOf(await mark({ payload: { session, tree } }))
          setPending(false)
          setFailed(failure)
          if (failure === null) onChanged()
        }}
      >
        {t("markSeen")}
      </Button>
    </>
  )
}

/**
 * The Changes tab of a session, where I review what Claude changed: all the changes since its
 * first message, or those since my last look (a review sent, or Mark as seen), committed or not;
 * against HEAD when the start could not be read. My notes on its lines and files are kept as a
 * draft on the server, and the bar sends them in one message. Read again when a turn ends, unless
 * a box is open. It opens on my last look when I have one. Above the diff, what Claude did with
 * the notes of each round it got (`RoundPanel`).
 */
export const SessionReview = ({
  session,
  working,
  turnEnd,
  others,
  joint,
}: {
  readonly session: string
  /** Claude is in a turn: the changes may still move, a review waits for its end. */
  readonly working: boolean
  /** The last end of a turn: when it changes, the changes are read again. */
  readonly turnEnd: number
  /** How many other open sessions work in the same checkout: their changes show here too. */
  readonly others: number
  /** Sent with other reviews by the page (a run's): no Send of its own. */
  readonly joint?: JointReview | undefined
}) => {
  const t = useT(ReviewsWebMessages)
  // "seen" falls back on the start while I never looked: the page opens on my last look if any.
  const [base, setBase] = useState<ReviewBase>("seen")
  const atom = sessionReviewAtom(reviewKeyOf(session, base))
  const review = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  // The open box: what it saved, and its flush, which Send waits for. A note it saved first counts
  // at once, before the draft is read again.
  const [born, setBorn] = useState<ReadonlyArray<Annotation>>([])
  const [box] = useState(() => makeOpenBox((note) => setBorn((before) => [...before, note])))

  // A turn that ends while a box is open reloads nothing: the page says the code moved.
  const readAt = useRef(turnEnd)
  const [moved, setMoved] = useState(false)
  const reload = () => {
    readAt.current = turnEnd
    setMoved(false)
    refresh()
  }
  useEffect(() => {
    if (turnEnd === readAt.current) return
    if (editing !== null) {
      setMoved(true)
      return
    }
    readAt.current = turnEnd
    setMoved(false)
    refresh()
  }, [turnEnd, editing, refresh])

  const value = AsyncResult.isSuccess(review) ? review.value : null
  // Read again, the draft holds them.
  useEffect(() => {
    if (value !== null) setBorn([])
  }, [value])
  const used = value?.base.used ?? null
  const byPath = useMemo(() => notesByPath(value?.draft.notes ?? []), [value])
  const files = value?.diff.files ?? []

  const step = (by: 1 | -1) => {
    if (files.length === 0) return
    const at = Math.max(
      0,
      files.findIndex((one) => one.path === selected),
    )
    const next = files[Math.min(files.length - 1, Math.max(0, at + by))]
    if (next !== undefined) setSelected(next.path)
  }
  const group = ReviewsWebMessages.text("title")
  useShortcut(
    {
      id: "reviews.nextFile",
      // Several reviews on one page (a run's): their files are not one list.
      keys: joint === undefined ? ["j"] : [],
      scope: "list",
      group,
      label: ReviewsWebMessages.text("nextFile"),
      run: () => step(1),
    },
    [files, selected, joint],
  )
  useShortcut(
    {
      id: "reviews.previousFile",
      keys: joint === undefined ? ["k"] : [],
      scope: "list",
      group,
      label: ReviewsWebMessages.text("previousFile"),
      run: () => step(-1),
    },
    [files, selected, joint],
  )

  // `n` and `p`: the notes of the draft, in the order of the files, then of the lines.
  const order = useMemo(
    () =>
      notesInOrder(
        files.map((file) => file.path),
        value?.draft.notes ?? [],
      ),
    [files, value],
  )
  const [jump, setJump] = useState<{ readonly id: string; readonly at: number } | null>(null)
  const stepToNote = (by: 1 | -1) => {
    const next = stepNote(order, jump?.id ?? null, by)
    if (next === null) return
    const path = notePathOf(next.note)
    if (path !== null) setSelected(path)
    setJump({ id: next.note.id, at: Date.now() })
  }
  useEffect(() => {
    if (jump === null) return
    // Once its file is drawn: the note, under its line or above the diff.
    const frame = requestAnimationFrame(() => {
      const found = document.querySelector<HTMLElement>(
        `[data-review-note="${CSS.escape(jump.id)}"]`,
      )
      found?.scrollIntoView({ block: "center" })
      found?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [jump])
  useShortcut(
    {
      id: "reviews.nextNote",
      keys: joint === undefined ? ["n"] : [],
      scope: "list",
      group,
      label: ReviewsWebMessages.text("nextNote"),
      run: () => stepToNote(1),
    },
    [order, jump, joint],
  )
  useShortcut(
    {
      id: "reviews.previousNote",
      keys: joint === undefined ? ["p"] : [],
      scope: "list",
      group,
      label: ReviewsWebMessages.text("previousNote"),
      run: () => stepToNote(-1),
    },
    [order, jump, joint],
  )

  const lost = value?.rounds.filter(
    (entry) => entry.delivery === "lost" && entry.round.restoredAt === null,
  )
  const queued = value?.rounds.filter((entry) => entry.delivery === "queued")
  const delivered = value?.rounds.filter((entry) => entry.delivery === "delivered") ?? []

  return (
    <section aria-label={t("title")} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-subtle px-3 text-small text-secondary">
        <SegmentedControl<ReviewBase>
          size="sm"
          aria-label={t("bases")}
          value={used === "seen" ? "seen" : "all"}
          onChange={setBase}
          options={[
            { value: "all", label: t("allChanges"), hint: t("sinceStartHint") },
            { value: "seen", label: t("sinceLastLook"), hint: t("sinceSeenHint") },
          ]}
        />
        {used === "head" ? (
          <span title={t("againstHeadHint")}>
            <Chip>{t("againstHead")}</Chip>
          </span>
        ) : value?.base.at != null ? (
          <span className="shrink-0 text-caption text-tertiary">
            {t("since", { at: value.base.at })}
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate text-caption text-tertiary">
          {used === "head" ? t("againstHeadHint") : ""}
        </span>
        <MarkSeen session={session} tree={value?.tree ?? null} onChanged={refresh} />
        <IconButton icon={RefreshCw} size="sm" label={t("refresh")} onClick={reload} />
      </div>
      {used === "head" && turnEnd > 0 ? (
        <Banner tone="warning" variant="inline">
          {t("baseUnreadable")}
        </Banner>
      ) : null}
      {value?.base.rewritten === true ? (
        <Banner tone="warning" variant="inline">
          {t("rewritten")}
        </Banner>
      ) : null}
      {others > 0 ? (
        <Banner tone="info" variant="inline">
          {t("otherSessions", { count: others })}
        </Banner>
      ) : null}
      {value !== null && value.skipped > 0 ? (
        <Banner tone="info" variant="inline">
          {t("skipped", { count: value.skipped })}
        </Banner>
      ) : null}
      {moved ? (
        <Banner
          tone="info"
          variant="inline"
          actions={
            <Button size="sm" icon={RefreshCw} onClick={reload}>
              {t("refresh")}
            </Button>
          }
        >
          {t("moved")}
        </Banner>
      ) : working ? (
        <Banner
          tone="info"
          variant="inline"
          actions={
            <Button size="sm" icon={RefreshCw} onClick={reload}>
              {t("refresh")}
            </Button>
          }
        >
          {t("working")}
        </Banner>
      ) : null}
      {lost?.map((entry) => (
        <LostRound key={entry.round.id} session={session} entry={entry} onChanged={refresh} />
      ))}
      {queued?.map((entry) => (
        <Banner key={entry.round.id} tone="waiting" variant="inline">
          {t("roundShort", { round: entry.round.number, notes: entry.round.notes.length })}
          {" · "}
          {t("queued")}
        </Banner>
      ))}
      <RoundPanel
        session={session}
        entries={delivered}
        onSelect={setSelected}
        onChanged={refresh}
      />
      <div className="flex min-h-0 flex-1 flex-col">
        <AsyncContent
          state={loadableOf(review)}
          skeleton={
            <div className="p-4">
              <SkeletonText lines={5} />
            </div>
          }
          errorTitle={t("failed")}
          onRetry={refresh}
          isEmpty={(found) => found.diff.files.length === 0 && found.draft.notes.length === 0}
          empty={
            <div className="flex flex-1 items-center justify-center p-6">
              {used === "seen" && value?.base.at != null ? (
                <EmptyState
                  icon={CircleCheck}
                  size="section"
                  framed={false}
                  title={t("nothingNew", { at: value.base.at })}
                  primary={
                    <Button size="sm" onClick={() => setBase("all")}>
                      {t("showAll")}
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={CircleCheck} size="section" framed={false} title={t("empty")} />
              )}
            </div>
          }
        >
          {(found) => (
            <ChangesPanes
              diff={found.diff}
              fill
              selected={selected}
              onSelect={setSelected}
              fileBadge={(path) => {
                const count = byPath.get(path)?.length ?? 0
                return count === 0 ? null : (
                  <CountBadge count={count} label={t("fileNotes", { count })} />
                )
              }}
              renderDiff={(file) => (
                <ReviewFile
                  key={file.path}
                  session={session}
                  file={file}
                  notes={byPath.get(file.path) ?? []}
                  editing={editing}
                  box={box}
                  onEditing={setEditing}
                  onChanged={refresh}
                />
              )}
            />
          )}
        </AsyncContent>
      </div>
      {value === null ? null : (
        <ReviewBar
          session={session}
          review={value}
          working={working}
          born={born}
          flushOpen={box.flush}
          onChanged={refresh}
          onSent={() => {
            box.clear()
            setEditing(null)
          }}
          joint={joint}
        />
      )}
    </section>
  )
}
