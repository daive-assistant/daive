import type {
  PermissionRequest,
  SendWhenRequest,
  Session,
  SessionOptions,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, SkeletonText } from "@daive/sdk/ui"
import {
  askOf,
  connectionLostAtom,
  failureTextOf,
  navigate,
  Seen,
  type SessionConversationProps,
  usePageContext,
  useShowing,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { ArrowRight } from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
} from "react"
import {
  composerTextAtom,
  editQueuedMessageAtom,
  interruptSessionAtom,
  moveQueuedMessageAtom,
  releaseQueueAtom,
  removeQueuedMessageAtom,
  sendQueuedNowAtom,
  sendToSessionAtom,
  sessionAtom,
  sessionRefusedAtom,
  sessionsFailedAtom,
  setSessionOptionsAtom,
  shownSessionsAtom,
} from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { sessionPartOf } from "../model/pageContextModel.ts"
import { lastReceiptKeyOf } from "../model/receiptModel.ts"
import { MODES, sessionTabRoute, taskPageRoute } from "../model/sessionsModel.ts"
import { runOfThread, type Thread, type Tick } from "../model/threads.ts"
import { tileKeyAction } from "../model/tileKeys.ts"
import { Composer } from "./composer/Composer.tsx"
import { Conversation } from "./conversation/Conversation.tsx"
import { ConversationSession, useToggleLine } from "./conversation/folds.tsx"
import { ALLOW_ATTRIBUTE, requestAnchor } from "./conversation/RequestCard.tsx"
import { OpenTaskContext, useStableActions } from "./conversation/SessionActions.tsx"
import { useRequestAnswer } from "./conversation/useRequestAnswer.ts"
import { NowDock, type NowKeys } from "./now/NowDock.tsx"
import { OptionsControls } from "./session/OptionsButton.tsx"
import { PluginStrips } from "./session/PluginStrips.tsx"
import { SleepStrip } from "./session/Strips.tsx"
import { reveal, type SessionReading, useSessionReading } from "./session/useSessionReading.ts"

/** Where a session held by Daive is drawn: its page, a tile among others, a plugin's panel. */
export type SessionSurface = "page" | "tile" | "panel"

export interface SessionBodyProps extends Omit<SessionConversationProps, "session"> {
  readonly session: string
  /** Where it is drawn: what it says before the first message, whether it takes the focus. */
  readonly surface: SessionSurface
  /** The composer's id, for a surface that focuses it (a tile among others). */
  readonly composerId?: string | undefined
  /**
   * Where the focus goes once the body can take it (a tile a surface opens): the composer's
   * field, or the card of the request it waits on; `null` leaves it where it is. Once per value.
   */
  readonly focus?: "request" | "composer" | null | undefined
  /** Escape in the composer's field: called instead of stopping the turn (a tile on a wall). */
  readonly onEscape?: (() => void) | undefined
  /**
   * `false`: shown without being read (a tile on a wall I did not open): the session is glanced
   * (`useShowing` with `glance`) instead of shown (`shownSessionsAtom`). `true` by default.
   */
  readonly marksRead?: boolean | undefined
  /**
   * The reading of a surface whose own header moves through the turns and searches them (the
   * page, a tile); read here otherwise.
   */
  readonly reading?: SessionReading | undefined
  /** Whether the conversation is looked at (`Seen`): the page's Conversation tab, a tile on screen. */
  readonly seen?: boolean
  /** The `seq` of the entry the page was sent to (`?request=`, `?at=`): its slice is drawn. */
  readonly wanted?: number | null
  /**
   * Opens every piece of work of the session (`+ N more`): the overview on its page; absent (a
   * tile, a panel), the session's page opens.
   */
  readonly onOverview?: (() => void) | undefined
  /**
   * Opens a piece of work beside (a thread of the margin, clicked or reached with `t`); absent (a
   * tile, a panel), the session's page opens on the call that started it.
   */
  readonly onOpenWork?: ((id: string, tick: Tick | null) => void) | undefined
}

/** What a new session suggests to start with on its page: a click sends it. */
const SUGGESTIONS = ["suggestExplain", "suggestTests", "suggestBranch"] as const

/** Before the first message: what the session is for, and messages sent in one click. */
export const Welcome = ({
  intro,
  suggestions,
  disabled,
  onSuggestion,
}: {
  readonly intro: ReactNode
  readonly suggestions: ReadonlyArray<string>
  readonly disabled: boolean
  readonly onSuggestion: (suggestion: string) => void
}) => {
  const t = useT(SessionsWebMessages)
  return (
    <div className="flex flex-col gap-4 py-4">
      {intro === undefined ? null : <div className="text-body text-secondary">{intro}</div>}
      {suggestions.length === 0 ? null : (
        <ul aria-label={t("suggestions")} className="flex flex-col gap-2">
          {suggestions.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                disabled={disabled}
                title={disabled ? t("disconnected") : t("suggestionSend")}
                onClick={() => onSuggestion(suggestion)}
                className="group flex w-full items-center gap-2 rounded-lg border border-default bg-raised px-3 py-2 text-left text-body text-primary transition-colors hover:border-working-line hover:bg-selected/60 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">{suggestion}</span>
                <ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 text-tertiary transition-colors group-hover:text-accent"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** `prefill` goes into the composer kept under `key` once per prefill's key, the caret at its end. */
export const usePrefill = (
  key: string,
  prefill: SessionConversationProps["prefill"],
  input: { readonly current: HTMLTextAreaElement | null },
) => {
  const setComposer = useAtomSet(composerTextAtom(key))
  useEffect(() => {
    if (prefill === undefined) return
    setComposer(prefill.text)
    requestAnimationFrame(() => {
      const area = input.current
      area?.focus()
      area?.setSelectionRange(prefill.text.length, prefill.text.length)
    })
  }, [prefill?.key, setComposer, prefill, input])
}

/**
 * While it is drawn, the session `id` is looked at: what arrives about it is read, not toasted.
 * Not `marksRead`: it is glanced instead, quiet while the window has the focus and never read.
 */
const useShown = (id: string, marksRead: boolean) => {
  const setShown = useAtomSet(shownSessionsAtom)
  useShowing(marksRead ? [] : [`/sessions/${id}`], { glance: true })
  useEffect(() => {
    if (!marksRead) return
    setShown((shown) => [...shown, id])
    return () =>
      setShown((shown) => {
        const at = shown.indexOf(id)
        return at === -1 ? shown : shown.toSpliced(at, 1)
      })
  }, [id, marksRead, setShown])
}

/**
 * Where the focus goes in the card of `request`: its real `Allow` when a yes shows all it allows
 * (`askOf` says `simple`), else the card itself.
 */
const focusInCard = (card: HTMLElement | null, request: PermissionRequest): HTMLElement | null =>
  card === null
    ? null
    : askOf(request) === "simple"
      ? (card.querySelector<HTMLElement>(`[${ALLOW_ATTRIBUTE}]`) ?? card)
      : card

/**
 * Puts the focus where `focus` says once it can be taken: the composer's field while it is
 * enabled, or the card of `request` once it is drawn in `root`. Once per value of `focus`: a
 * request that comes later, or the session moving, never takes the focus back from where I am.
 */
const useFocusOnce = (
  focus: "request" | "composer" | null,
  root: RefObject<HTMLDivElement | null>,
  input: RefObject<HTMLTextAreaElement | null>,
  request: PermissionRequest | null,
  drawn: boolean,
) => {
  const taken = useRef<"request" | "composer" | null>(null)
  useEffect(() => {
    if (focus !== taken.current && taken.current !== null) taken.current = null
    if (focus === null || taken.current === focus) return
    const target =
      focus === "composer"
        ? input.current !== null && !input.current.disabled
          ? input.current
          : null
        : request === null || !drawn
          ? null
          : focusInCard(
              [...(root.current?.querySelectorAll<HTMLElement>("[id]") ?? [])].find(
                (element) => element.id === requestAnchor(request.id),
              ) ?? null,
              request,
            )
    if (target === null) return
    target.focus()
    taken.current = focus
  })
}

/** Whether `target` is where the person types: the keys of the line are theirs there. */
const typingIn = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

/**
 * A session Daive holds, drawn the same on its page, in a tile and in a plugin's panel: its
 * conversation, the plugins' strips, the line « Now » and its tasks, Claude's sleep, and the composer. It tells that the session shows
 * (`shownSessionsAtom`) wherever it is drawn, or that it is glanced (`marksRead: false`). The surface around it (a header, a frame) is the
 * caller's.
 */
export const SessionBody = (props: SessionBodyProps) => {
  const t = useT(SessionsWebMessages)
  // This session alone: the body is not drawn again when another one moves.
  const session = useAtomValue(sessionAtom(props.session))
  const failed = useAtomValue(sessionsFailedAtom)
  useShown(props.session, props.marksRead ?? true)
  if (session == null) {
    return failed ? (
      <div className="p-4">
        <Banner tone="danger">{t("conversationFailed")}</Banner>
      </div>
    ) : (
      <div className="flex flex-col gap-4 p-4">
        <SkeletonText lines={3} />
      </div>
    )
  }
  return props.reading === undefined ? (
    <ReadBody {...props} session={session} />
  ) : (
    <Body {...props} session={session} reading={props.reading} />
  )
}

type BodyProps = Omit<SessionBodyProps, "session" | "reading"> & { readonly session: Session }

/** A body that reads the conversation itself: no header around it moves through it. */
const ReadBody = (props: BodyProps) => {
  const reading = useSessionReading(props.session, props.seen ?? true)
  return <Body {...props} reading={reading} />
}

const Body = ({
  session,
  surface,
  reading,
  composerId,
  seen = true,
  wanted = null,
  intro,
  suggestions,
  prefill,
  onTurnEnded,
  options = false,
  placeholder,
  onOverview,
  onOpenWork,
  focus = null,
  onEscape,
}: BodyProps & { readonly reading: SessionReading }) => {
  const id = session.id
  const t = useT(SessionsWebMessages)
  const send = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const interrupt = useAtomSet(interruptSessionAtom, { mode: "promiseExit" })
  const removeQueued = useAtomSet(removeQueuedMessageAtom, { mode: "promiseExit" })
  const editQueued = useAtomSet(editQueuedMessageAtom, { mode: "promiseExit" })
  const moveQueued = useAtomSet(moveQueuedMessageAtom, { mode: "promiseExit" })
  const sendQueuedNow = useAtomSet(sendQueuedNowAtom, { mode: "promiseExit" })
  const releaseQueue = useAtomSet(releaseQueueAtom, { mode: "promiseExit" })
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const lost = useAtomValue(connectionLostAtom)
  const [refused, setRefused] = useAtom(sessionRefusedAtom(id))
  const input = useRef<HTMLTextAreaElement>(null)
  const keys = useRef<NowKeys | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const toggleLine = useToggleLine()
  const { entries, items, turns, scroller } = reading
  useFocusOnce(focus, root, input, reading.waiting, entries !== undefined)
  // A plugin's panel tells the page what it shows; the page and a tile leave that to the page.
  usePageContext(surface === "panel" ? sessionPartOf(session, turns) : null)
  usePrefill(id, prefill, input)

  // An answer that ended: the surface reads what changed.
  const working = session.status === "running" || session.status === "waiting"
  const wasWorking = useRef(working)
  useEffect(() => {
    if (wasWorking.current && !working) onTurnEnded?.()
    wasWorking.current = working
  }, [working, onTurnEnded])

  const sendText = async (message: string, when?: SendWhenRequest) =>
    failureTextOf(
      await send({ payload: { id, text: message, ...(when === undefined ? {} : { when }) } }),
    )
  const onOptions = async (next: SessionOptions) =>
    setRefused(failureTextOf(await setOptions({ payload: { id, options: next } })))
  const answering = useRequestAnswer(id, { onFailure: setRefused })
  const actions = useStableActions({ ...answering, openTurn: reading.showTurn })
  // `r` and a click on the line « Ready »: the receipt of the last answer, opened where it is.
  const lastReceipt = lastReceiptKeyOf(turns, reading.receipts, working)
  const openReceipt =
    lastReceipt === null
      ? null
      : () => {
          toggleLine(id, lastReceipt)
          requestAnimationFrame(() =>
            reveal(
              reading.scroller.current?.querySelector(`[data-receipt="${lastReceipt}"]`) ?? null,
            ),
          )
        }
  const overview = onOverview ?? (() => navigate(sessionTabRoute(id, "conversation")))
  // A thread of the margin opens its task beside, on the page; a tile or a panel opens the page
  // with that task beside (a run's thread: on the call that started it).
  const { openTurn, scrollToSeq } = reading
  const turnsNow = useRef(turns)
  turnsNow.current = turns
  const openThread = useCallback(
    (thread: Thread, tick: Tick | null) => {
      if (onOpenWork !== undefined) return onOpenWork(thread.id, tick)
      if (surface !== "page") {
        navigate(
          runOfThread(thread.id) !== null
            ? `${sessionTabRoute(id, "conversation")}?at=${thread.from}`
            : taskPageRoute(id, thread.id),
        )
        return
      }
      const turn = turnsNow.current.find(
        (one) =>
          one.message?.seq === thread.from || one.answer.some((item) => item.seq === thread.from),
      )
      if (turn !== undefined) openTurn(turn.key)
      scrollToSeq(thread.from)
    },
    [onOpenWork, surface, id, openTurn, scrollToSeq],
  )
  // A task's « Open » (its end line, its row under the line): beside, where the page has a side;
  // from a tile or a panel, the session's page opens with that side.
  const openWorkNow = useRef(onOpenWork)
  openWorkNow.current = onOpenWork
  const openTask = useCallback(
    (task: string) => {
      const open = openWorkNow.current
      if (open !== undefined) open(task, null)
      else navigate(taskPageRoute(id, task))
    },
    [id],
  )
  // In a tile, the keys of the line act only while it has the focus.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (surface !== "tile" || event.defaultPrevented) return
    const action = tileKeyAction({
      key: event.key,
      mod: event.metaKey || event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      typing: typingIn(event.target),
      searchable: false,
    })
    const run =
      action === "composer" || action === "needsMe" || action === "background" || action === "work"
        ? keys.current?.[action]
        : undefined
    if (run === undefined) return
    event.preventDefault()
    run()
  }

  const modeWords = t(
    MODES.find((mode) => mode.value === session.permissionMode)?.label ?? "modeDefault",
  )
  const where =
    session.worktree?.branch ?? session.cwd.split("/").filter(Boolean).at(-1) ?? session.cwd
  // The intro only for a session that never had a message: one whose conversation is still
  // being read shows its skeleton, never the suggestions of a new session. A plugin's panel says
  // what it was given; the page and a tile say what the session is.
  const empty = session.started ? (
    <div className="flex flex-col gap-4">
      <SkeletonText lines={3} />
    </div>
  ) : (
    <Welcome
      intro={
        surface === "panel" && intro === undefined
          ? undefined
          : (intro ?? t("newIntro", { title: session.title, where, mode: modeWords }))
      }
      suggestions={suggestions ?? (surface === "page" ? SUGGESTIONS.map((key) => t(key)) : [])}
      disabled={lost}
      onSuggestion={(suggestion) => void sendText(suggestion).then(setRefused)}
    />
  )

  return (
    <ConversationSession value={id}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: in a tile, the keys of its line, scoped to it; each has its own control too. */}
      <div
        ref={root}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        data-surface={surface}
        onKeyDown={onKeyDown}
      >
        {options ? (
          <div className="flex justify-end border-b border-subtle px-4 py-2.5">
            <OptionsControls
              session={session}
              onChange={(next) => void onOptions(next)}
              mode={false}
            />
          </div>
        ) : null}
        {entries === undefined ? (
          <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
            {reading.failed ? (
              <Banner tone="danger">{t("conversationFailed")}</Banner>
            ) : (
              <SkeletonText lines={3} />
            )}
          </div>
        ) : (
          // Out of sight, it listens to nothing: what Claude writes is read on the way back.
          <Seen when={seen}>
            <OpenTaskContext value={openTask}>
              <Conversation
                session={session}
                items={items}
                turns={turns}
                full={reading.full}
                actions={actions}
                empty={empty}
                scroller={scroller}
                hit={reading.hit}
                wanted={wanted}
                receipts={reading.receipts}
                onOpenThread={openThread}
                onOverview={overview}
                threadKeys={surface === "page"}
                densityOn={surface === "page" ? "page" : "small"}
              />
            </OpenTaskContext>
          </Seen>
        )}
        <PluginStrips session={session} />
        <Seen when={seen}>
          <NowDock
            session={session}
            surface={surface}
            reading={reading}
            composer={input}
            refused={refused}
            onRefused={setRefused}
            send={sendText}
            onMore={overview}
            onReceipt={openReceipt}
            onOpenTask={openTask}
            keys={keys}
          />
        </Seen>
        <SleepStrip session={session} onRefused={setRefused} />
        <Composer
          session={session}
          connected={!lost}
          inputRef={input}
          id={composerId}
          placeholder={placeholder}
          // Only the page and a tile take the focus, and only while the session waits for its
          // first message; a panel's prefill puts the caret where it goes.
          autoFocus={surface !== "panel" && !session.started}
          onEscape={onEscape}
          actions={{
            send: sendText,
            stop: async () => failureTextOf(await interrupt({ payload: { id } })),
            removeQueued: async (message) =>
              failureTextOf(await removeQueued({ payload: { id, message } })),
            editQueued: async (message, text) =>
              failureTextOf(await editQueued({ payload: { id, message, text } })),
            moveQueued: async (message, to) =>
              failureTextOf(await moveQueued({ payload: { id, message, to } })),
            sendQueuedNow: async (message) =>
              failureTextOf(await sendQueuedNow({ payload: { id, message } })),
            releaseQueue: async () =>
              failureTextOf(await releaseQueue({ payload: { id, start: false } })),
          }}
        />
      </div>
    </ConversationSession>
  )
}
