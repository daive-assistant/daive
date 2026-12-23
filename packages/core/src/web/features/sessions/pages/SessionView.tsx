import {
  isUnderWay,
  ReceiptsMessages,
  type Session,
  type SessionOptions,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Banner, SplitPane } from "@daive/sdk/ui"
import {
  failureTextOf,
  navigate,
  type SideOpen,
  usePageContext,
  useShortcut,
  useSlots,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { FlaskConical } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { SessionReview } from "../../reviews/index.ts"
import { TargetSidePane, useSessionTargets, useTargetSides, WorksOn } from "../../runs/index.ts"
import { ConversationSession, useToggleLine } from "../components/conversation/folds.tsx"
import { requestAnchor } from "../components/conversation/RequestCard.tsx"
import { RerunContext, useRerun } from "../components/conversation/useRerun.tsx"
import { SessionBody } from "../components/SessionBody.tsx"
import { OverviewSide } from "../components/session/OverviewSide.tsx"
import { SessionHeader, type SessionTab } from "../components/session/SessionHeader.tsx"
import { SessionSideContext, SidePane } from "../components/session/SessionSides.tsx"
import { RunSide, TaskSide } from "../components/session/TaskSide.tsx"
import { reveal, useSessionReading } from "../components/session/useSessionReading.ts"
import {
  closeSessionAtom,
  othersInCheckoutAtom,
  sessionRefusedAtom,
  setSessionOptionsAtom,
} from "../data/sessions.ts"
import { densityAtom } from "../data/work.ts"
import { SessionsWebMessages } from "../messages.ts"
import { lastEndOf, seqOfRequest } from "../model/conversationModel.ts"
import { nextDensity } from "../model/densityModel.ts"
import { contextSideOf, sessionPartOf } from "../model/pageContextModel.ts"
import { lastReceiptKeyOf } from "../model/receiptModel.ts"
import { sessionTabRoute } from "../model/sessionsModel.ts"
import {
  availableSidesOf,
  fileSidesOf,
  firstSideWidthOf,
  OPEN_SIDES_KEY,
  OVERVIEW_SIDE,
  openSideOf,
  parseOpenSides,
  runOfSide,
  runSideOf,
  SIDE_MAX,
  SIDE_MIN,
  sidePaneOf,
  sidesOf,
  splitsFor,
  taskOfSide,
  taskSideOf,
  withOpenSide,
} from "../model/sideModel.ts"
import { runOfThread, type Tick } from "../model/threads.ts"
import type { Turn } from "../model/turnsModel.ts"

/** The side the page was left with for this session, if any. */
const readWantedSide = (session: string): string | null => {
  try {
    return parseOpenSides(localStorage.getItem(OPEN_SIDES_KEY))[session] ?? null
  } catch {
    return null
  }
}

const writeWantedSide = (session: string, side: string | null) => {
  try {
    const open = parseOpenSides(localStorage.getItem(OPEN_SIDES_KEY))
    localStorage.setItem(OPEN_SIDES_KEY, JSON.stringify(withOpenSide(open, session, side)))
  } catch {
    // Kept for this visit only.
  }
}

/** How long the entry I was sent to flashes (`animate-flash`). */
const FLASH_MS = 1200

/** Whether `turn` holds the entry `seq`. */
const holdsSeq = (turn: Turn, seq: number) =>
  turn.message?.seq === seq || turn.answer.some((item) => item.seq === seq)

/**
 * Below this width of the page's split, px, an open side covers the conversation, which stays
 * mounted underneath: the conversation's 400, the side's 360 and the handle.
 */
const SIDE_COVERS = 780

/** A session's page once it is known: its header, full width, then its tab and its side. */
export const SessionView = ({
  session,
  tab: routed,
  request,
  at,
  task: sentTask = null,
}: {
  readonly session: Session
  /** The tab the route shows (`/sessions/<id>/changes`): switching tabs changes the route. */
  readonly tab: SessionTab
  /** `?request=`, a notification's link: its card comes into view, once. */
  readonly request: string | null
  /** `?at=<seq>`: that entry comes into view, once. */
  readonly at: number | null
  /** `?task=<id>` (a tile's, a panel's « Open »): that task opens beside, once. */
  readonly task?: string | null
}) => {
  const id = session.id
  const t = useT(SessionsWebMessages)
  const text = useText()
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const setRefused = useAtomSet(sessionRefusedAtom(id))
  const close = useAtomSet(closeSessionAtom, { mode: "promiseExit" })
  const { sessionPanels, sessionSides } = useSlots()
  // A session without a folder has no changes to show: its conversation, whatever the route.
  const tab: SessionTab = session.workspace === null ? "conversation" : routed
  const onTab = useCallback(
    (next: SessionTab) => {
      if (next !== tab) navigate(sessionTabRoute(id, next))
    },
    [id, tab],
  )
  // One side at a time splits the page: the overview, a plugin's (VS Code on the folder, and the
  // file a card asked it to show), or a target the session works on that its plugin draws there;
  // the one left open for this session. A plugin not loaded yet, or targets not read yet, keep
  // their place in the wish. None is open the first time: `o` opens the overview.
  const sides = useMemo(() => sidesOf(sessionSides, session), [sessionSides, session])
  const worksOn = useSessionTargets(id)
  const targetSides = useTargetSides(worksOn)
  const [wantedSide, setWantedSide] = useState(() => readWantedSide(id))
  const [sideOpen, setSideOpen] = useState<SideOpen | null>(null)
  // A task's or a run's side is open while the page lives: it is never kept for the next visit.
  const sideTask = taskOfSide(wantedSide)
  const sideRun = runOfSide(wantedSide)
  const sideId =
    sideTask !== null || sideRun !== null
      ? wantedSide
      : openSideOf(
          wantedSide,
          availableSidesOf([
            ...sides.map(({ value }) => value.id),
            ...targetSides.map((one) => one.id),
          ]),
        )
  const overview = sideId === OVERVIEW_SIDE
  const side = sides.find(({ value }) => value.id === sideId) ?? null
  const targetSide = targetSides.find((one) => one.id === sideId) ?? null
  const splitOpen =
    overview || sideTask !== null || sideRun !== null || side !== null || targetSide !== null
  // A plugin's side has a width of its own, kept for it alone, the first one its `width` of the
  // split; the core's sides share theirs.
  const split = useRef<HTMLDivElement | null>(null)
  const sidePane = sidePaneOf(side?.value.id ?? null)
  const sideWidth = firstSideWidthOf(side?.value.width, split.current?.clientWidth ?? null)
  // Where the focus was when a side opened: it goes back there when the side closes.
  const focusBefore = useRef<HTMLElement | null>(null)
  const splitNow = useRef(splitOpen)
  splitNow.current = splitOpen
  const chooseSide = useCallback(
    (next: string | null, open: SideOpen | null = null) => {
      if (next !== null && !splitNow.current) {
        focusBefore.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null
      }
      setWantedSide(next)
      setSideOpen(open)
      if (taskOfSide(next) === null && runOfSide(next) === null) writeWantedSide(id, next)
      if (next === null) {
        const back = focusBefore.current
        focusBefore.current = null
        if (back?.isConnected === true) requestAnimationFrame(() => back.focus())
      }
    },
    [id],
  )
  // A plugin's side is asked first (`onOpen`): it may open elsewhere and leave the page as it is.
  const current = useRef(session)
  current.current = session
  const askSide = useCallback(
    (next: string, open: SideOpen | null) => {
      const asked = sides.find(({ value }) => value.id === next)
      const now = current.current
      if (
        asked === undefined ||
        splitsFor(asked.value.onOpen, { session: now, folder: now.cwd, open }, console.error)
      ) {
        chooseSide(next, open)
      }
    },
    [sides, chooseSide],
  )
  const toggleSide = useCallback(
    (next: string) => (sideId === next ? chooseSide(null) : askSide(next, null)),
    [chooseSide, askSide, sideId],
  )
  // The side open, as the file icons of a call read it.
  const openPluginSide = side?.value.id ?? null
  const sideApi = useMemo(
    () => ({
      sides: fileSidesOf(sides),
      open: openPluginSide,
      openFile: askSide,
      show: (next: string) =>
        next === openPluginSide || !sides.some(({ value }) => value.id === next)
          ? null
          : () => askSide(next, null),
    }),
    [sides, openPluginSide, askSide],
  )

  // Behind the Changes tab, the conversation listens to nothing: it is read once on the way back.
  const reading = useSessionReading(session, tab === "conversation")
  const { items, turns, search, jump, scrollToSeq, scroller } = reading
  const showTurn = reading.showTurn
  const toggleOverview = useCallback(() => toggleSide(OVERVIEW_SIDE), [toggleSide])
  // `+ N more` under the line « Now »: every piece of work, in the overview, which it never closes.
  const openOverview = useCallback(() => chooseSide(OVERVIEW_SIDE), [chooseSide])
  // A thread of the margin, a row under the line, a task's end: its task beside.
  // Where an agent was when I clicked its thread: the side opens after that call. Any other way
  // of opening a task (its row, its end line) opens it at its end.
  const [here, setHere] = useState<{ readonly task: string; readonly tick: Tick } | null>(null)
  const openTask = useCallback(
    (task: string) => {
      setHere(null)
      chooseSide(taskSideOf(task))
    },
    [chooseSide],
  )
  const openRun = useCallback(
    (run: string) => {
      setHere(null)
      chooseSide(runSideOf(run))
    },
    [chooseSide],
  )
  const openWork = useCallback(
    (work: string, tick: Tick | null) => {
      const run = runOfThread(work)
      if (run !== null) return openRun(run)
      openTask(work)
      if (tick !== null) setHere({ task: work, tick })
    },
    [openTask, openRun],
  )
  // `?task=` opens its task beside once, then leaves the address.
  useEffect(() => {
    if (sentTask === null) return
    openWork(sentTask, null)
    navigate(sessionTabRoute(id, "conversation"), { replace: true })
  }, [sentTask, openWork, id])
  // « Show in the conversation »: the call that started a task, its old turn opened.
  const { openTurn: openTurnOf } = reading
  const showCall = useCallback(
    (toolUse: string) => {
      const item = items.find((one) => one.kind === "tool" && one.use.id === toolUse)
      if (item === undefined) return
      const turn = turns.find((one) => holdsSeq(one, item.seq))
      if (turn !== undefined) openTurnOf(turn.key)
      scrollToSeq(item.seq)
    },
    [items, turns, openTurnOf, scrollToSeq],
  )
  usePageContext(
    sessionPartOf(
      session,
      turns,
      contextSideOf(side?.value ?? null, targetSide?.target ?? null, session.cwd),
    ),
  )

  useShortcut(
    {
      id: "session.previousTurn",
      keys: ["["],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: SessionsWebMessages.text("shortcutPreviousTurn"),
      run: () => jump(-1),
    },
    [jump],
  )
  useShortcut(
    {
      id: "session.nextTurn",
      keys: ["]"],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: SessionsWebMessages.text("shortcutNextTurn"),
      run: () => jump(1),
    },
    [jump],
  )
  // `r`: what the last answer did, in the Conversation tab alone.
  const toggleLine = useToggleLine()
  const lastReceipt =
    tab === "conversation"
      ? lastReceiptKeyOf(
          turns,
          reading.receipts,
          session.status === "running" || session.status === "waiting",
        )
      : null
  useShortcut(
    {
      id: "session.receipt",
      keys: lastReceipt === null ? [] : ["r"],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: ReceiptsMessages.text("shortcutToggle"),
      run: () => {
        if (lastReceipt !== null) toggleLine(id, lastReceipt)
      },
    },
    [lastReceipt, toggleLine, id],
  )
  // `Shift+R`: that check again, with the receipt open, where its command is under my eyes.
  const rerun = useRerun(session, turns, reading.receipts)
  useShortcut(
    {
      id: "session.receipt.rerun",
      keys: tab === "conversation" && rerun?.open === true ? ["shift+r"] : [],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: ReceiptsMessages.text("shortcutRerun"),
      run: () => {
        void rerun?.run()
      },
    },
    [rerun, tab],
  )
  useShortcut(
    {
      id: "core.sessionOverview",
      keys: ["o"],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: SessionsWebMessages.text("overview"),
      run: toggleOverview,
    },
    [toggleOverview],
  )
  // `v`: the next density, the turn I read kept in place.
  const [density, setDensity] = useAtom(densityAtom("page"))
  const others = useAtomValue(othersInCheckoutAtom(id))
  useShortcut(
    {
      id: "core.sessionDensity",
      keys: tab === "conversation" ? ["v"] : [],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: SessionsWebMessages.text("shortcutDensity"),
      run: () => setDensity(nextDensity(density)),
    },
    [tab, density, setDensity],
  )
  const searchable = turns.length > 0 && tab === "conversation"
  useShortcut(
    {
      id: "session.search",
      keys: searchable ? ["mod+f"] : [],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: SessionsWebMessages.text("searchConversation"),
      run: () => search.start(),
    },
    [searchable],
  )
  // `[` and `]` typed with Option (some Mac keyboard layouts): the registry leaves Alt chords alone.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return
      if (event.key !== "[" && event.key !== "]") return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      )
        return
      event.preventDefault()
      jump(event.key === "]" ? 1 : -1)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [jump])

  // `?request=` (a notification's link) and `?at=` bring their entry into view once per value,
  // its old turn opened and its slice drawn; then they leave the address: an entry that comes
  // after does not bring me back there.
  const [wanted, setWanted] = useState<{ readonly seq: number; readonly request: string | null }>()
  const sentTo = request !== null ? `request:${request}` : at !== null ? `at:${at}` : null
  const handled = useRef<string | null>(null)
  const openTurn = reading.openTurn
  useEffect(() => {
    if (sentTo === null) {
      handled.current = null
      return
    }
    if (items.length === 0 || handled.current === sentTo) return
    handled.current = sentTo
    // `?at=` may name an entry folded into an item (a call's result): the item it is in.
    const seq =
      request !== null
        ? seqOfRequest(items, request)
        : (items.findLast((item) => at !== null && item.seq <= at)?.seq ?? null)
    const turn = seq === null ? undefined : turns.find((one) => holdsSeq(one, seq))
    if (seq !== null && turn !== undefined) {
      openTurn(turn.key)
      setWanted({ seq, request })
    }
    navigate(sessionTabRoute(id, tab), { replace: true })
  }, [sentTo, request, at, items, turns, openTurn, id, tab])
  useEffect(() => {
    if (wanted === undefined) return
    const frame = requestAnimationFrame(() => {
      const element =
        (wanted.request === null ? null : document.getElementById(requestAnchor(wanted.request))) ??
        scroller.current?.querySelector(`[data-seq="${wanted.seq}"]`) ??
        null
      if (element === null) return
      reveal(element)
      element.classList.add("animate-flash")
      window.setTimeout(() => element.classList.remove("animate-flash"), FLASH_MS)
    })
    return () => cancelAnimationFrame(frame)
  }, [wanted])

  const onOptions = async (options: SessionOptions) =>
    setRefused(failureTextOf(await setOptions({ payload: { id, options } })))
  const onClose = async (worktree: "keep" | "remove") => {
    const exit = await close({ payload: { id, worktree } })
    if (Exit.isSuccess(exit)) navigate("/sessions")
    return failureTextOf(exit)
  }
  const panels = sessionPanels.filter(({ value }) => value.when?.(session) ?? true)
  const lastEnd = lastEndOf(items)

  const conversationColumn = (
    <div
      className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${tab === "conversation" ? "" : "hidden"}`}
    >
      {/* Behind the Changes tab, it listens to nothing: what Claude writes is read on the way back. */}
      <SessionBody
        session={id}
        surface="page"
        reading={reading}
        seen={tab === "conversation"}
        wanted={wanted?.seq ?? null}
        onOverview={openOverview}
        onOpenWork={openWork}
      />
    </div>
  )

  const sideTitle = overview
    ? t("overview")
    : sideTask !== null
      ? t("taskSideTitle")
      : sideRun !== null
        ? t("runSideTitle")
        : side !== null
          ? text(side.value.title)
          : targetSide !== null
            ? targetSide.target.label
            : undefined
  const beside = (
    <div className="relative flex h-full min-h-0 min-w-0">
      {conversationColumn}
      {tab === "changes" && session.workspace !== null ? (
        // One frame, the tab's: the changes fill it, under a bar like the conversation's.
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SessionReview
            session={id}
            working={isUnderWay(session.status)}
            turnEnd={lastEnd?.seq ?? 0}
            others={others}
          />
        </div>
      ) : null}
    </div>
  )

  return (
    <ConversationSession value={id}>
      <RerunContext value={rerun}>
        <SessionSideContext value={sideApi}>
          <div className="flex h-full min-h-0 flex-col">
            <SessionHeader
              session={session}
              onOptions={(options) => void onOptions(options)}
              onClose={onClose}
              tab={tab}
              onTab={onTab}
              sides={sides}
              openSide={sideId}
              onToggleSide={toggleSide}
              overviewOpen={overview}
              onToggleOverview={toggleOverview}
              worksOn={
                <WorksOn
                  worksOn={worksOn}
                  sides={targetSides}
                  open={sideId}
                  onToggle={toggleSide}
                />
              }
              turns={turns}
              onPickTurn={showTurn}
              search={search}
            />
            {session.grant.shadow ? (
              <Banner tone="info" icon={FlaskConical} variant="page">
                {t("dryRunSession")}
              </Banner>
            ) : null}
            <div ref={split} className="relative flex min-h-0 flex-1 bg-raised">
              {/* Always split: the conversation is never remounted when a side comes or goes. */}
              <SplitPane
                id="session.side"
                cover={SIDE_COVERS}
                className="h-full w-full"
                panes={[
                  { id: "main", min: 400, default: "fill", children: beside },
                  {
                    id: sidePane,
                    ...(sideTitle === undefined ? {} : { label: sideTitle }),
                    min: SIDE_MIN,
                    max: SIDE_MAX,
                    default: sideWidth,
                    collapsed: splitOpen ? undefined : 0,
                    children: overview ? (
                      <OverviewSide
                        session={session}
                        items={items}
                        receipts={reading.receipts}
                        panels={panels}
                        onReveal={scrollToSeq}
                        onOpenTask={openTask}
                        onOpenRun={openRun}
                        onChanges={session.workspace === null ? null : () => onTab("changes")}
                        onClose={() => chooseSide(null)}
                      />
                    ) : sideTask !== null ? (
                      <TaskSide
                        key={sideTask}
                        session={session}
                        task={sideTask}
                        here={here?.task === sideTask ? here.tick : null}
                        onOpenTask={openTask}
                        onShowCall={showCall}
                        onClose={() => chooseSide(null)}
                      />
                    ) : sideRun !== null ? (
                      <RunSide
                        key={sideRun}
                        run={sideRun}
                        onShowCall={showCall}
                        onClose={() => chooseSide(null)}
                      />
                    ) : side !== null ? (
                      <SidePane
                        key={side.value.id}
                        side={side}
                        session={session}
                        open={sideOpen}
                        onClose={() => chooseSide(null)}
                      />
                    ) : targetSide !== null ? (
                      <TargetSidePane
                        key={targetSide.id}
                        side={targetSide}
                        onClose={() => chooseSide(null)}
                      />
                    ) : null,
                  },
                ]}
              />
            </div>
          </div>
        </SessionSideContext>
      </RerunContext>
    </ConversationSession>
  )
}
