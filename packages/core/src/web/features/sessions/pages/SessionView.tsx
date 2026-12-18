import {
  type PermissionDecision,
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
  usePageContext,
  useShortcut,
  useSlots,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { ArrowRight } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { TargetSidePane, useSessionTargets, useTargetSides, WorksOn } from "../../runs/index.ts"
import { CheckoutChanges } from "../../workspaces/index.ts"
import { Composer } from "../components/composer/Composer.tsx"
import { Conversation } from "../components/conversation/Conversation.tsx"
import { ConversationSession, useToggleLine } from "../components/conversation/folds.tsx"
import { requestAnchor } from "../components/conversation/RequestCard.tsx"
import { useStableActions } from "../components/conversation/SessionActions.tsx"
import { ActivityPanel } from "../components/session/ActivityPanel.tsx"
import { SessionSideContext, SidePane } from "../components/session/SessionSides.tsx"
import { type SessionTab, SessionTop } from "../components/session/SessionTop.tsx"
import { ErrorStrip, PlanStrip, StatusStrip, WaitingStrip } from "../components/session/Strips.tsx"
import { TurnsBar } from "../components/session/TurnsBar.tsx"
import { reveal, useSessionReading } from "../components/session/useSessionReading.ts"
import {
  answerPermissionAtom,
  closeSessionAtom,
  interruptSessionAtom,
  removeQueuedMessageAtom,
  sendToSessionAtom,
  setSessionOptionsAtom,
} from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { lastEndOf, lastMessageOf } from "../model/conversationModel.ts"
import { contextSideOf, sessionPartOf } from "../model/pageContextModel.ts"
import { lastReceiptKeyOf } from "../model/receiptModel.ts"
import { MODES, sessionTabRoute } from "../model/sessionsModel.ts"
import {
  fileSidesOf,
  OPEN_SIDES_KEY,
  openSideOf,
  parseOpenSides,
  sidesOf,
  withOpenSide,
} from "../model/sideModel.ts"

/** What a new session suggests to start with: a click sends it. */
const SUGGESTIONS = ["suggestExplain", "suggestTests", "suggestBranch"] as const

/** The message that picks up a cut answer, as the server sends it after a parked answer. */
const RESUME = "continue"

/** Where the Activity panel's choice is kept. */
const ACTIVITY_HIDDEN = "daive.sessionActivity.hidden"

/** From this width the Activity panel sits beside the conversation; below, over it. */
const WIDE = "(min-width: 1280px)"

const useWide = () =>
  useSyncExternalStore(
    (onChange) => {
      const list = matchMedia(WIDE)
      list.addEventListener("change", onChange)
      return () => list.removeEventListener("change", onChange)
    },
    () => matchMedia(WIDE).matches,
    () => true,
  )

const readHidden = () => {
  try {
    return localStorage.getItem(ACTIVITY_HIDDEN) === "true"
  } catch {
    return false
  }
}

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

/** The side's first width, px: the same for every side, the person's own is kept. */
const SIDE_WIDTH = 580

/** A session's page once it is known: its top, its body card, its tabs. */
export const SessionView = ({
  session,
  tab: routed,
  request,
}: {
  readonly session: Session
  /** The tab the route shows (`/sessions/<id>/changes`): switching tabs changes the route. */
  readonly tab: SessionTab
  /** `?request=`, a notification's link: its card comes into view. */
  readonly request: string | null
}) => {
  const id = session.id
  const t = useT(SessionsWebMessages)
  const text = useText()
  const answer = useAtomSet(answerPermissionAtom, { mode: "promiseExit" })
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
  const wide = useWide()
  const [hidden, setHidden] = useState(readHidden)
  const [overlay, setOverlay] = useState(false)

  // A side splits the page: a plugin's (VS Code on the folder, and the file a card asked it to
  // show), or a target the session works on that its plugin draws there; the one left open for
  // this session. A plugin not loaded yet, or targets not read yet, keep their place in the wish.
  const sides = useMemo(() => sidesOf(sessionSides, session), [sessionSides, session])
  const worksOn = useSessionTargets(id)
  const targetSides = useTargetSides(worksOn)
  const [wantedSide, setWantedSide] = useState(() => readWantedSide(id))
  const [sideFile, setSideFile] = useState<string | null>(null)
  const sideId = openSideOf(wantedSide, [
    ...sides.map(({ value }) => value.id),
    ...targetSides.map((one) => one.id),
  ])
  const side = sides.find(({ value }) => value.id === sideId) ?? null
  const targetSide = targetSides.find((one) => one.id === sideId) ?? null
  const splitOpen = side !== null || targetSide !== null
  const chooseSide = useCallback(
    (next: string | null, file: string | null = null) => {
      setWantedSide(next)
      setSideFile(file)
      writeWantedSide(id, next)
      if (next !== null) setOverlay(false)
    },
    [id],
  )
  const toggleSide = useCallback(
    (next: string) => chooseSide(sideId === next ? null : next),
    [chooseSide, sideId],
  )
  // The side open, as the file icons of a call read it.
  const openPluginSide = side?.value.id ?? null
  const sideApi = useMemo(
    () => ({
      sides: fileSidesOf(sides),
      open: openPluginSide,
      openFile: (target: string, file: string) => chooseSide(target, file),
    }),
    [sides, openPluginSide, chooseSide],
  )

  // The Activity panel sits beside the conversation when the page is wide and no side takes the
  // room; otherwise it slides over it, on demand.
  const inline = wide && !splitOpen
  const activity = tab === "conversation" && (inline ? !hidden : overlay)
  const toggleActivity = () => {
    if (!inline) {
      setOverlay(!overlay)
      return
    }
    setHidden(!hidden)
    try {
      localStorage.setItem(ACTIVITY_HIDDEN, String(!hidden))
    } catch {
      // Kept for this visit only.
    }
  }

  const reading = useSessionReading(session, scroller)
  const { entries, items, turns, full, plan, waiting, waitingAway, search, jump, scrollToSeq } =
    reading
  const showTurn = reading.showTurn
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

  // `?request=` (a notification's link) brings its card into view.
  useEffect(() => {
    if (request === null || items.length === 0) return
    document.getElementById(requestAnchor(request))?.scrollIntoView({ block: "center" })
  }, [request, items.length])

  const failureOf = (exit: Exit.Exit<unknown, unknown>) => failureTextOf(exit)
  const sendText = async (message: string) =>
    failureOf(await send({ payload: { id, text: message } }))
  const onAnswer = async (requestId: string, decision: PermissionDecision) =>
    failureOf(await answer({ payload: { id, requestId, decision } }))
  const onOptions = async (options: SessionOptions) =>
    setError(failureOf(await setOptions({ payload: { id, options } })))
  const actions = useStableActions({
    answer: onAnswer,
    planApproved: () => void onOptions({ permissionMode: "auto" }),
    openTurn: showTurn,
  })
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
      <TurnsBar
        turns={turns}
        onPick={showTurn}
        search={search}
        onShowActivity={activity ? undefined : toggleActivity}
      />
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

  const sideTitle =
    side !== null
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
      {activity ? (
        inline ? (
          <ActivityPanel
            session={session}
            items={items}
            panels={panels}
            onReveal={scrollToSeq}
            onHide={toggleActivity}
          />
        ) : (
          <div className="absolute inset-y-0 right-0 z-10 flex bg-raised shadow-lg">
            <ActivityPanel
              session={session}
              items={items}
              panels={panels}
              onReveal={(seq) => {
                setOverlay(false)
                scrollToSeq(seq)
              }}
              onHide={toggleActivity}
            />
          </div>
        )
      ) : null}
    </div>
  )

  return (
    <ConversationSession value={id}>
      <SessionSideContext value={sideApi}>
        <div className="flex h-full min-h-0 flex-col">
          <SessionTop
            session={session}
            onOptions={(options) => void onOptions(options)}
            onClose={onClose}
            tab={tab}
            onTab={onTab}
            sides={sides}
            openSide={sideId}
            onToggleSide={toggleSide}
            worksOn={
              <WorksOn worksOn={worksOn} sides={targetSides} open={sideId} onToggle={toggleSide} />
            }
          />
          <div className="flex min-h-0 flex-1 flex-col px-5 pt-4 pb-5 sm:px-8 lg:px-12 lg:pb-8">
            <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-xl border border-default bg-raised shadow-xs">
              {/* Always split: the conversation is never remounted when a side comes or goes. */}
              <SplitPane
                id="session.side"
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
                    children:
                      side !== null ? (
                        <SidePane
                          key={side.value.id}
                          side={side}
                          session={session}
                          file={sideFile}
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
        </div>
      </SessionSideContext>
    </ConversationSession>
  )
}
