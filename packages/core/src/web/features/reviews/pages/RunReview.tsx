import { isUnderWay, type Run, type Session } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  EmptyState,
  Select,
  SkeletonText,
  toast,
} from "@daive/sdk/ui"
import { loadableOf, useShortcut } from "@daive/sdk/web"
import type { AsyncResult } from "effect/reactivity"
import { FileDiff, FolderGit2, Send } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { type JointEntry, type JointReview, SessionReview } from "../components/SessionReview.tsx"
import { ReviewsWebMessages } from "../messages.ts"
import { othersInCheckout } from "../model/reviewModel.ts"
import {
  type ReviewGroup,
  recipientOf,
  reviewGroupsOf,
  type SentReview,
  sendEach,
} from "../model/runReviewModel.ts"

/**
 * The last end of a turn of `session`, as its row tells it: what Claude wrote is read again once
 * it stops working, never while a box is open (`SessionReview`).
 */
const useTurnEnd = (session: Session): number => {
  const working = isUnderWay(session.status)
  const [end, setEnd] = useState(session.updatedAt)
  useEffect(() => {
    if (!working) setEnd(session.updatedAt)
  }, [working, session.updatedAt])
  return end
}

/** One folder's changes, the session that gets its notes, and its draft. */
const FolderReview = ({
  group,
  chosen,
  onChoose,
  held,
  joint,
}: {
  readonly group: ReviewGroup<Session>
  readonly chosen: string | undefined
  readonly onChoose: (session: string) => void
  readonly held: ReadonlyArray<Session>
  readonly joint: JointReview
}) => {
  const t = useT(ReviewsWebMessages)
  const recipient = recipientOf(group, chosen)
  const session = group.sessions.find((one) => one.id === recipient) ?? group.sessions[0]
  if (session === undefined) return null
  return (
    <section
      aria-label={`${t("folder")} ${group.folder}`}
      data-testid="run-review-folder"
      className="flex h-[calc(100vh-13rem)] min-h-[32rem] flex-col overflow-hidden rounded-xl border border-default bg-raised shadow-xs"
    >
      <header className="flex min-w-0 items-center gap-2.5 border-b border-subtle px-4 py-2.5">
        <FolderGit2 aria-hidden className="size-4 shrink-0 text-tertiary" />
        <span
          className="min-w-0 flex-1 truncate font-mono text-mono-sm text-primary"
          title={group.folder}
        >
          {group.folder}
        </span>
        <span className="shrink-0 text-small text-secondary">{t("recipient")}</span>
        {group.sessions.length > 1 ? (
          <Select
            size="sm"
            aria-label={t("recipient")}
            title={t("recipientHint")}
            value={session.id}
            onChange={onChoose}
            options={group.sessions.map((one) => ({ value: one.id, label: one.title }))}
            className="max-w-64"
          />
        ) : (
          <span
            className="min-w-0 max-w-64 truncate text-small font-medium text-primary"
            title={t("recipientHint")}
          >
            {session.title}
          </span>
        )}
      </header>
      <ReviewOf key={session.id} session={session} held={held} joint={joint} />
    </section>
  )
}

/** The Changes of the session that gets a folder's notes, its Send left to the page. */
const ReviewOf = ({
  session,
  held,
  joint,
}: {
  readonly session: Session
  readonly held: ReadonlyArray<Session>
  readonly joint: JointReview
}) => {
  const turnEnd = useTurnEnd(session)
  return (
    <SessionReview
      session={session.id}
      working={isUnderWay(session.status)}
      turnEnd={turnEnd}
      others={othersInCheckout(session, held)}
      joint={joint}
    />
  )
}

/** The folders of a run once its sessions are read, and the one button that sends them all. */
const RunReviewBody = ({
  run,
  held,
}: {
  readonly run: Run
  readonly held: ReadonlyArray<Session>
}) => {
  const t = useT(ReviewsWebMessages)
  const { groups, left } = useMemo(() => reviewGroupsOf(run.sessions, held), [run.sessions, held])
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({})
  const [entries, setEntries] = useState<ReadonlyMap<string, JointEntry>>(new Map())
  const [pending, setPending] = useState(false)
  const [outcome, setOutcome] = useState<ReadonlyArray<SentReview> | null>(null)

  const report = useCallback((session: string, entry: JointEntry | null) => {
    setEntries((before) => {
      if (entry === null && !before.has(session)) return before
      const next = new Map(before)
      if (entry === null) next.delete(session)
      else next.set(session, entry)
      return next
    })
  }, [])
  const joint = useMemo<JointReview>(() => ({ report }), [report])

  const recipients = groups.map((group) => recipientOf(group, chosen[group.folder]))
  const ready = recipients.filter((session) => entries.get(session)?.ready === true)
  const working = ready.some((id) => {
    const session = held.find((one) => one.id === id)
    return session !== undefined && isUnderWay(session.status)
  })

  const sendAll = async () => {
    if (ready.length === 0 || pending) return
    setPending(true)
    setOutcome(null)
    const sent = await sendEach(
      ready,
      async (session) => {
        const entry = entries.get(session)
        return entry === undefined ? ReviewsWebMessages.text("sendFailed") : entry.send()
      },
      ReviewsWebMessages.text("sendFailed"),
    )
    setPending(false)
    const done = sent.filter((one) => one.refused === null).length
    if (done === sent.length) {
      toast({ tone: "success", title: t("sentAll", { count: done }) })
    } else {
      setOutcome(sent)
    }
  }

  useShortcut(
    {
      id: "reviews.sendAll",
      keys: groups.length === 0 ? [] : ["mod+shift+enter"],
      scope: "target",
      group: ReviewsWebMessages.text("title"),
      label: ReviewsWebMessages.text("runReview"),
      run: () => void sendAll(),
    },
    [groups, ready, entries, pending],
  )

  if (groups.length === 0) {
    return (
      <EmptyState
        icon={FileDiff}
        size="section"
        title={t("noRunSessions")}
        description={t("noRunSessionsHint")}
      />
    )
  }

  const notSent = outcome?.filter((one) => one.refused !== null).length ?? 0
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-small text-secondary">{t("runReviewHint")}</p>
        <Button
          variant="primary"
          icon={Send}
          shortcut="Mod+Shift+Enter"
          showShortcut
          pending={pending}
          disabledReason={ready.length === 0 ? t("nothingYet") : undefined}
          onClick={() => void sendAll()}
        >
          {working ? t("queueAll", { count: ready.length }) : t("sendAll", { count: ready.length })}
        </Button>
      </div>
      {outcome === null || notSent === 0 ? null : (
        <Banner tone="warning" variant="inline">
          {t("sentOf", { sent: outcome.length - notSent, total: outcome.length })}
        </Banner>
      )}
      {left === 0 ? null : (
        <Banner tone="info" variant="inline">
          {t("leftOut", { count: left })}
        </Banner>
      )}
      {groups.map((group) => (
        <FolderReview
          key={group.folder}
          group={group}
          chosen={chosen[group.folder]}
          onChoose={(session) => setChosen((before) => ({ ...before, [group.folder]: session }))}
          held={held}
          joint={joint}
        />
      ))}
    </div>
  )
}

/**
 * `/runs/:id/review`, the Review tab of a run: one review for all it changed. Its sessions are
 * grouped by the folder they work in (two sessions of one folder show the same changes); each
 * folder's notes are the draft of the session that gets them, among those Daive still holds, the
 * last one the run opened unless I choose another; `Send 3 reviews` sends each on its own, and a
 * refusal is told under its folder without stopping the others.
 */
export const RunReview = ({
  run,
  held,
}: {
  readonly run: Run
  /** The sessions Daive holds, as the sessions list reads them. */
  readonly held: AsyncResult.AsyncResult<ReadonlyArray<Session>, unknown>
}) => {
  const t = useT(ReviewsWebMessages)
  return (
    <AsyncContent
      state={loadableOf(held)}
      skeleton={<SkeletonText lines={6} />}
      errorTitle={t("failed")}
    >
      {(sessions) => <RunReviewBody run={run} held={sessions} />}
    </AsyncContent>
  )
}
