import {
  ReceiptsMessages,
  type Session,
  type SessionOptions,
  type Text,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { SkeletonText, SplitPane } from "@daive/sdk/ui"
import {
  connectionLostAtom,
  failureTextOf,
  navigate,
  Seen,
  type SideOpen,
  usePageContext,
  useShortcut,
  useSlots,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { ArrowRight } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { TargetSidePane, useSessionTargets, useTargetSides, WorksOn } from "../../runs/index.ts"
import { CheckoutChanges } from "../../workspaces/index.ts"
import { Composer } from "../components/composer/Composer.tsx"
import { Conversation } from "../components/conversation/Conversation.tsx"
import { ConversationSession, useToggleLine } from "../components/conversation/folds.tsx"
import { requestAnchor } from "../components/conversation/RequestCard.tsx"
import { useStableActions } from "../components/conversation/SessionActions.tsx"
import { useRequestAnswer } from "../components/conversation/useRequestAnswer.ts"
import { RerunContext, useRerun } from "../components/conversation/useRerun.tsx"
import { OverviewSide } from "../components/session/OverviewSide.tsx"
import { SessionHeader, type SessionTab } from "../components/session/SessionHeader.tsx"
import { SessionSideContext, SidePane } from "../components/session/SessionSides.tsx"
import {
  ErrorStrip,
  PlanStrip,
  PluginStrips,
  StatusStrip,
  WaitingStrip,
} from "../components/session/Strips.tsx"
import { reveal, useSessionReading } from "../components/session/useSessionReading.ts"
import {
  closeSessionAtom,
  interruptSessionAtom,
  removeQueuedMessageAtom,
  sendToSessionAtom,
  setSessionOptionsAtom,
} from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { lastEndOf, lastMessageOf, seqOfRequest } from "../model/conversationModel.ts"
import { contextSideOf, sessionPartOf } from "../model/pageContextModel.ts"
import { lastReceiptKeyOf } from "../model/receiptModel.ts"
import { MODES, sessionTabRoute } from "../model/sessionsModel.ts"
import type { Turn } from "../model/turnsModel.ts"
import {
  availableSidesOf,
  fileSidesOf,
  OPEN_SIDES_KEY,
  OVERVIEW_SIDE,
  openSideOf,
  parseOpenSides,
  sidesOf,
  splitsFor,
  withOpenSide,
} from "../model/sideModel.ts"

/** What a new session suggests to start with: a click sends it. */
const SUGGESTIONS = ["suggestExplain", "suggestTests", "suggestBranch"] as const

/** The message that picks up a cut answer, as the server sends it after a parked answer. */
const RESUME = "continue"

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

/** The side's first width, px: the same for every side, the person's own is kept. */
const SIDE_WIDTH = 580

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
}: {
  readonly session: Session
  /** The tab the route shows (`/sessions/<id>/changes`): switching tabs changes the route. */
  readonly tab: SessionTab
  /** `?request=`, a notification's link: its card comes into view, once. */
  readonly request: string | null
  /** `?at=<seq>`: that entry comes into view, once. */
  readonly at: number | null
}) => {
  const id = session.id
  const t = useT(SessionsWebMessages)
  const text = useText()
  const send = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const interrupt = useAtomSet(interruptSessionAtom, { mode: "promiseExit" })
  const removeQueued = useAtomSet(removeQueuedMessageAtom, { mode: "promiseExit" })
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const close = useAtomSet(closeSessionAtom, { mode: "promiseExit" })
  const { sessionPanels, sessionSides } = useSlots()
  const lost = useAtomValue(connectionLostAtom)
  const [error, setError] = useState<Text | null>(null)
  const clearError = useCallback(() => setError(null), [])
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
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
  const sideId = openSideOf(
    wantedSide,
    availableSidesOf([...sides.map(({ value }) => value.id), ...targetSides.map((one) => one.id)]),
  )
  const overview = sideId === OVERVIEW_SIDE
  const side = sides.find(({ value }) => value.id === sideId) ?? null
  const targetSide = targetSides.find((one) => one.id === sideId) ?? null
  const splitOpen = overview || side !== null || targetSide !== null
  const chooseSide = useCallback(
    (next: string | null, open: SideOpen | null = null) => {
      setWantedSide(next)
      setSideOpen(open)
      writeWantedSide(id, next)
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
    }),
    [sides, openPluginSide, askSide],
  )

  const reading = useSessionReading(session, scroller)
  const { entries, items, turns, full, plan, waiting, waitingAway, search, jump, scrollToSeq } =
    reading
  const showTurn = reading.showTurn
  const toggleOverview = useCallback(() => toggleSide(OVERVIEW_SIDE), [toggleSide])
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
      id: "session.overview",
      keys: ["o"],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: SessionsWebMessages.text("overview"),
      run: toggleOverview,
    },
    [toggleOverview],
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

  const failureOf = (exit: Exit.Exit<unknown, unknown>) => failureTextOf(exit)
  const sendText = async (message: string) =>
    failureOf(await send({ payload: { id, text: message } }))
  const onOptions = async (options: SessionOptions) =>
    setError(failureOf(await setOptions({ payload: { id, options } })))
  const answering = useRequestAnswer(id, { onFailure: setError })
  const actions = useStableActions({ ...answering, openTurn: showTurn })
  const onClose = async (worktree: "keep" | "remove") => {
    const exit = await close({ payload: { id, worktree } })
    if (Exit.isSuccess(exit)) navigate("/sessions")
    return failureOf(exit)
  }
  const panels = sessionPanels.filter(({ value }) => value.when?.(session) ?? true)
  const lastMessage = lastMessageOf(items)
  const lastEnd = lastEndOf(items)
  const modeWords = t(
    MODES.find((mode) => mode.value === session.permissionMode)?.label ?? "modeDefault",
  )
  const where =
    session.worktree?.branch ?? session.cwd.split("/").filter(Boolean).at(-1) ?? session.cwd

  // The intro only for a session that never had a message: one whose conversation is still
  // being read shows its skeleton, never the suggestions of a new session.
  const empty = session.started ? (
    <div className="flex flex-col gap-6">
      <SkeletonText lines={3} />
      <SkeletonText lines={5} />
    </div>
  ) : (
    <div className="flex flex-col gap-4 py-10">
      <p className="text-body text-secondary">
        {t("newIntro", { title: session.title, where, mode: modeWords })}
      </p>
      <ul aria-label={t("suggestions")} className="flex flex-col gap-2">
        {SUGGESTIONS.map((key) => (
          <li key={key}>
            <button
              type="button"
              disabled={lost}
              title={lost ? t("disconnected") : t("suggestionSend")}
              onClick={() => void sendText(t(key)).then(setError)}
              className="group flex w-full items-center gap-2 rounded-lg border border-default bg-raised px-3 py-2 text-left text-body text-primary transition-colors hover:border-working-line hover:bg-selected/60 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="min-w-0 flex-1">{t(key)}</span>
              <ArrowRight
                aria-hidden
                className="size-4 shrink-0 text-tertiary transition-colors group-hover:text-accent"
              />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )

  const conversationColumn = (
    <div
      className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${tab === "conversation" ? "" : "hidden"}`}
    >
      {entries === undefined ? (
        <div className="flex min-h-0 flex-1 flex-col gap-6 px-6 py-6">
          {reading.failed ? (
            <p role="alert" className="text-small text-danger">
              {t("conversationFailed")}
            </p>
          ) : (
            <>
              <SkeletonText lines={3} />
              <SkeletonText lines={5} />
            </>
          )}
        </div>
      ) : (
        // Behind the Changes tab, it listens to nothing: what Claude writes is read on the way back.
        <Seen when={tab === "conversation"}>
          <Conversation
            session={session}
            items={items}
            turns={turns}
            full={full}
            actions={actions}
            empty={empty}
            scroller={scroller}
            hit={reading.hit}
            wanted={wanted?.seq ?? null}
            receipts={reading.receipts}
          />
        </Seen>
      )}
      <StatusStrip
        session={session}
        lastError={lastEnd?.error ?? null}
        onResume={() => void sendText(RESUME).then(setError)}
        onRetry={lastMessage === null ? null : () => void sendText(lastMessage).then(setError)}
      />
      {waiting === null || !waitingAway ? null : (
        <WaitingStrip
          count={session.pending.length}
          onGo={() => reveal(document.getElementById(requestAnchor(waiting.id)))}
        />
      )}
      {plan === null ? null : <PlanStrip plan={plan} />}
      <ErrorStrip error={error} onDone={clearError} />
      <PluginStrips session={session} />
      <Composer
        session={session}
        connected={!lost}
        inputRef={input}
        autoFocus={!session.started}
        actions={{
          send: sendText,
          stop: async () => failureOf(await interrupt({ payload: { id } })),
          removeQueued: async (message) =>
            failureOf(await removeQueued({ payload: { id, message } })),
        }}
      />
    </div>
  )

  const sideTitle = overview
    ? t("overview")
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
          <CheckoutChanges
            key={lastEnd?.seq ?? 0}
            workspace={session.workspace}
            branch={session.worktree?.branch ?? null}
            fill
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
            <div className="relative flex min-h-0 flex-1 bg-raised">
              {/* Always split: the conversation is never remounted when a side comes or goes. */}
              <SplitPane
                id="session.side"
                cover={SIDE_COVERS}
                className="h-full w-full"
                panes={[
                  { id: "main", min: 400, default: "fill", children: beside },
                  {
                    id: "side",
                    ...(sideTitle === undefined ? {} : { label: sideTitle }),
                    min: 360,
                    max: 1200,
                    default: SIDE_WIDTH,
                    collapsed: splitOpen ? undefined : 0,
                    children: overview ? (
                      <OverviewSide
                        session={session}
                        items={items}
                        receipts={reading.receipts}
                        panels={panels}
                        onReveal={scrollToSeq}
                        onChanges={session.workspace === null ? null : () => onTab("changes")}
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
