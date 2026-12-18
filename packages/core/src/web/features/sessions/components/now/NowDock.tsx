import type { Session, SessionTask, Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Elapsed, Tooltip } from "@daive/sdk/ui"
import { failureTextOf, useSeenAtomValue, useShortcut } from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { ChevronDown, ListTodo } from "lucide-react"
import {
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  backgroundSessionTaskAtom,
  releaseQueueAtom,
  retryPausedTurnAtom,
  stopSessionTaskAtom,
} from "../../data/sessions.ts"
import {
  holdupAtom,
  liveTasksAtom,
  lostSinceAtom,
  nowRowsShownAtom,
  writingKindAtom,
} from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { lastMessageOf } from "../../model/conversationModel.ts"
import { type Now, nowOf, nowRowsOf, REFUSED_MS, shownRowsOf } from "../../model/nowModel.ts"
import { requestAnchor } from "../conversation/RequestCard.tsx"
import type { SessionReading } from "../session/useSessionReading.ts"
import { reveal } from "../session/useSessionReading.ts"
import { type NowActions, NowLine } from "./NowLine.tsx"
import { NOW_ROW, NowRows } from "./NowRows.tsx"
import { PlanList } from "./PlanList.tsx"

/** The message that picks up a cut answer, as the server sends it after a parked answer. */
const RESUME = "continue"

/**
 * "Try now": sends the paused turn of the session `id` before the limit resets. It gives back why
 * it did not go (no place for its process), `null` when it did; refused again by Claude, the turn
 * stays paused.
 */
export const useRetryPausedTurn = (id: string | undefined) => {
  const retry = useAtomSet(retryPausedTurnAtom, { mode: "promiseExit" })
  return useCallback(
    async (): Promise<Text | null> =>
      id === undefined ? null : failureTextOf(await retry({ payload: { id } })),
    [id, retry],
  )
}

/** What the keys of a session do to its line, for a surface that reads its own keys (a tile). */
export interface NowKeys {
  readonly composer: () => void
  readonly needsMe: () => void
  readonly background: () => void
  readonly work: () => void
}

/** The keys of the line on the session's page: the core's own (`core.session…`), in the `?` sheet. */
const PAGE_KEYS = {
  group: SessionsWebMessages.text("shortcutsGroup"),
  scope: "target",
} as const

/**
 * The dock above the composer: the plan's steps when opened, the line « Now », then the tasks
 * under way (3 rows at most on the page, 1 elsewhere). Its height changes only when a task comes
 * or goes, or when I open the plan: never when the line changes its words.
 */
export const NowDock = ({
  session,
  surface,
  reading,
  composer,
  refused,
  onRefused,
  send,
  onMore,
  onReceipt,
  onOpenTask = null,
  keys,
}: {
  readonly session: Session
  readonly surface: "page" | "tile" | "panel"
  readonly reading: SessionReading
  readonly composer: RefObject<HTMLTextAreaElement | null>
  /** What the server refused last; it leaves by itself. */
  readonly refused: Text | null
  readonly onRefused: (text: Text | null) => void
  readonly send: (text: string) => Promise<Text | null>
  /** Opens every task: the overview on the page, the session's page elsewhere. */
  readonly onMore: () => void
  /** Opens the receipt of the last answer; `null` when it has none. */
  readonly onReceipt: (() => void) | null
  /** Opens a task beside (`›`, `Enter` on its row); `null`: its call comes into view instead. */
  readonly onOpenTask?: ((task: string) => void) | null
  /** Filled with what the keys do, for a surface that reads them itself. */
  readonly keys?: RefObject<NowKeys | null>
}) => {
  const id = session.id
  const t = useT(SessionsWebMessages)
  const tasks = useAtomValue(liveTasksAtom(id))
  const holdup = useSeenAtomValue(holdupAtom(id))
  // Behind the Changes tab, it listens to no draft: the line is read on the way back.
  const writing = useSeenAtomValue(writingKindAtom(id))
  const lostSince = useAtomValue(lostSinceAtom)
  const [rowsShown, setRowsShown] = useAtom(nowRowsShownAtom)
  const [planOpen, setPlanOpen] = useState(false)
  const stopTask = useAtomSet(stopSessionTaskAtom, { mode: "promiseExit" })
  const toBackground = useAtomSet(backgroundSessionTaskAtom, { mode: "promiseExit" })
  const retryPaused = useRetryPausedTurn(id)
  const release = useAtomSet(releaseQueueAtom, { mode: "promiseExit" })
  const planId = useId()
  const list = useRef<HTMLUListElement>(null)
  const { items, turns, entries, receipts, plan, waiting, waitingAway, scroller } = reading

  // A refusal says itself for a few seconds, then leaves.
  useEffect(() => {
    if (refused === null) return
    const timer = setTimeout(() => onRefused(null), REFUSED_MS)
    return () => clearTimeout(timer)
  }, [refused, onRefused])

  const calls = useMemo(
    () => new Set(items.flatMap((item) => (item.kind === "tool" ? [item.use.id] : []))),
    [items],
  )
  const last = turns.at(-1)
  const turnSince = useMemo(() => {
    const seq = last?.message?.seq
    return seq === undefined ? null : (entries?.find((entry) => entry.seq === seq)?.at ?? null)
  }, [last, entries])
  const now: Now = nowOf({
    session,
    items,
    tasks,
    holdup,
    writing,
    lostSince,
    refused,
    requestOutOfView: waitingAway,
    receipt: last === undefined ? null : (receipts[turns.length - 1] ?? null),
    turnSince,
  })
  const frozen = lostSince !== null
  const all = useMemo(() => nowRowsOf(tasks, calls), [tasks, calls])
  const shown = shownRowsOf(all, surface === "page" ? 3 : 1)
  const count = all.rows.length + all.elsewhere

  const goThere = useCallback(() => {
    if (waiting !== null) reveal(document.getElementById(requestAnchor(waiting.id)))
  }, [waiting])
  const background = useCallback(async () => {
    if (holdup === null || !holdup.canBackground) return
    onRefused(failureTextOf(await toBackground({ payload: { id, toolUse: holdup.toolUse } })))
  }, [holdup, toBackground, id, onRefused])
  const focusComposer = useCallback(() => composer.current?.focus(), [composer])
  const work = useCallback(() => {
    if (!rowsShown) setRowsShown(true)
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[${NOW_ROW}]`)?.focus())
  }, [rowsShown, setRowsShown])
  const lastMessage = lastMessageOf(items)
  const actions: NowActions = {
    goThere,
    background: () => void background(),
    tryNow: () => void retryPaused().then(onRefused),
    startNow: () =>
      void release({ payload: { id, start: true } }).then((exit) => onRefused(failureTextOf(exit))),
    resume: () => void send(RESUME).then(onRefused),
    retry: lastMessage === null ? undefined : () => void send(lastMessage).then(onRefused),
    receipt: onReceipt ?? undefined,
  }

  useImperativeHandle(keys, () => ({
    composer: focusComposer,
    needsMe: goThere,
    background: () => void background(),
    work,
  }))

  const page = surface === "page"
  const waits = waiting !== null
  const backgroundable = holdup?.canBackground === true
  useShortcut(
    {
      ...PAGE_KEYS,
      id: "core.sessionComposer",
      keys: page ? ["i"] : [],
      label: SessionsWebMessages.text("shortcutComposer"),
      run: focusComposer,
    },
    [page, focusComposer],
  )
  useShortcut(
    {
      ...PAGE_KEYS,
      id: "core.sessionNeedsMe",
      keys: page && waits ? ["."] : [],
      label: SessionsWebMessages.text("shortcutNeedsMe"),
      run: goThere,
    },
    [page, waits, goThere],
  )
  useShortcut(
    {
      ...PAGE_KEYS,
      id: "core.sessionBackground",
      keys: page && backgroundable ? ["b"] : [],
      label: SessionsWebMessages.text("shortcutBackground"),
      run: () => void background(),
    },
    [page, backgroundable, background],
  )
  useShortcut(
    {
      ...PAGE_KEYS,
      id: "core.sessionWork",
      keys: page && count > 0 ? ["w"] : [],
      label: SessionsWebMessages.text("shortcutWork"),
      run: work,
    },
    [page, count, work],
  )

  const underWay = now._tag === "Working" || now._tag === "Holdup"
  const right = (
    <span className="flex shrink-0 items-center gap-1.5 text-caption text-tertiary">
      {plan === null ? null : (
        <button
          type="button"
          aria-expanded={planOpen}
          aria-controls={planOpen ? planId : undefined}
          title={t("nowPlanHint")}
          onClick={() => setPlanOpen(!planOpen)}
          className="flex items-center gap-1 rounded-sm px-1 tabular-nums hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
        >
          <ListTodo aria-hidden className="size-3.5" />
          {t("planStrip", { done: plan.done, total: plan.todos.length })}
        </button>
      )}
      {underWay && turnSince !== null ? (
        <Tooltip content={t("nowTurnTime")}>
          <span>
            <Elapsed from={turnSince} frozen={frozen} />
          </span>
        </Tooltip>
      ) : null}
      {count === 0 ? null : (
        <button
          type="button"
          aria-expanded={rowsShown}
          title={rowsShown ? t("nowRowsHide") : t("nowRowsShow")}
          onClick={() => setRowsShown(!rowsShown)}
          className="flex items-center gap-1 rounded-sm px-1 tabular-nums hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
        >
          {rowsShown ? null : t("nowTasks", { count })}
          <ChevronDown
            aria-hidden
            className={`size-3.5 transition-transform motion-reduce:transition-none ${rowsShown ? "rotate-180" : ""}`}
          />
        </button>
      )}
    </span>
  )

  return (
    <div data-testid="now-dock" className="shrink-0 border-t border-subtle px-4">
      <div className="mx-auto w-full max-w-3xl">
        {plan === null || !planOpen ? null : <PlanList plan={plan} id={planId} />}
        <NowLine now={now} actions={actions} frozen={frozen} cwd={session.cwd} right={right} />
        {rowsShown ? (
          <NowRows
            list={list}
            shown={shown}
            frozen={frozen}
            lostReason={frozen ? t("disconnected") : null}
            actions={{
              stop: async (task: SessionTask) =>
                onRefused(failureTextOf(await stopTask({ payload: { id, task: task.id } }))),
              background: (task: SessionTask) => {
                if (task.toolUse === null) return
                void toBackground({ payload: { id, toolUse: task.toolUse } }).then((exit) =>
                  onRefused(failureTextOf(exit)),
                )
              },
              opens: onOpenTask !== null,
              show: (task: SessionTask) => {
                if (onOpenTask !== null) return onOpenTask(task.id)
                const box = scroller.current
                if (box === null || task.toolUse === null) return
                reveal(box.querySelector(`[data-task-call="${CSS.escape(task.toolUse)}"]`))
              },
              more: onMore,
              composer: focusComposer,
            }}
          />
        ) : null}
      </div>
    </div>
  )
}

/** A line « Now » alone, for a conversation whose session is not made yet: its refusal only. */
export const RefusedLine = ({
  refused,
  onDone,
}: {
  readonly refused: Text | null
  readonly onDone: () => void
}) => {
  useEffect(() => {
    if (refused === null) return
    const timer = setTimeout(onDone, REFUSED_MS)
    return () => clearTimeout(timer)
  }, [refused, onDone])
  if (refused === null) return null
  return (
    <div className="shrink-0 border-t border-subtle px-4">
      <div className="mx-auto w-full max-w-3xl">
        <NowLine now={{ _tag: "Refused", text: refused }} />
      </div>
    </div>
  )
}
