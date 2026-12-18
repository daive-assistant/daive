import {
  type Session,
  type SessionOptions,
  sessionActivityOf,
  type Text,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, SkeletonText } from "@daive/sdk/ui"
import {
  connectionLostAtom,
  failureTextOf,
  ReceiptMark,
  Seen,
  type SessionTileProps,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Sparkles } from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import {
  interruptSessionAtom,
  removeQueuedMessageAtom,
  sendToSessionAtom,
  sessionAtom,
  sessionsFailedAtom,
  setSessionOptionsAtom,
} from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { lastEndOf, lastMessageOf } from "../model/conversationModel.ts"
import { lastReceiptKeyOf } from "../model/receiptModel.ts"
import { MODES } from "../model/sessionsModel.ts"
import { tileKeyAction } from "../model/tileKeys.ts"
import { Composer } from "./composer/Composer.tsx"
import { Conversation } from "./conversation/Conversation.tsx"
import { ConversationSession, useToggleLine } from "./conversation/folds.tsx"
import { requestAnchor } from "./conversation/RequestCard.tsx"
import { useStableActions } from "./conversation/SessionActions.tsx"
import { useRequestAnswer } from "./conversation/useRequestAnswer.ts"
import { RerunContext, useRerun } from "./conversation/useRerun.tsx"
import { SessionStatus } from "./SessionStatus.tsx"
import { OptionsControls } from "./session/OptionsButton.tsx"
import { ErrorStrip, PlanStrip, StatusStrip, WaitingStrip } from "./session/Strips.tsx"
import { SearchField, TurnsMenu } from "./session/TurnsMenu.tsx"
import { reveal, useSessionReading } from "./session/useSessionReading.ts"

/** The message that picks up a cut answer, as the session's page sends it. */
const RESUME = "continue"

/** Whether `target` is where the person types: `[` and `]` are theirs there. */
const typingIn = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

/**
 * The frame of a tile: a size container of its own, so that its header hides its selects while it
 * is short wherever it is placed.
 */
const Frame = ({
  fills,
  onKeyDown,
  frame,
  children,
}: {
  readonly fills: boolean
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
  readonly frame?: RefObject<HTMLDivElement | null>
  readonly children: ReactNode
}) => (
  // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the conversation inside it, scoped to it; each has its own control too.
  <div
    ref={frame}
    onKeyDown={onKeyDown}
    className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-default bg-raised shadow-xs [container-type:size] ${fills ? "h-full" : "h-[36rem]"}`}
  >
    {children}
  </div>
)

/** The compact header: the title and its status, the folder and the mode, then the selects. */
const CompactHeader = ({
  title,
  status,
  actions,
  folder,
  options,
}: {
  readonly title: string
  readonly status: ReactNode
  readonly actions: ReactNode
  readonly folder?: ReactNode
  readonly options?: ReactNode
}) => (
  <header className="flex shrink-0 flex-col gap-1.5 border-b border-default px-4 py-2.5">
    <div className="flex min-w-0 items-center gap-2">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-linear-to-br from-brand-from to-brand-to text-primary-fg">
        <Sparkles aria-hidden className="size-3" />
      </span>
      <span className="min-w-0 flex-1 truncate text-body font-semibold text-primary" title={title}>
        {title}
      </span>
      {status}
      <span className="-mr-1.5 flex shrink-0 items-center">{actions}</span>
    </div>
    {folder}
    {options === undefined ? null : (
      // Short, the tile leaves this line to the conversation: the folder line says the mode.
      <div className="[@container(max-height:30rem)]:hidden">{options}</div>
    )}
  </header>
)

/**
 * A live session in a panel (`Host.SessionTile`), as a surface of several sessions shows it: what
 * its page has, in less room. Its keys act inside it alone, so that several tiles side by side never move
 * together; its composer takes the focus only while the session waits for its first message.
 */
export const SessionTile = ({
  session: id,
  actions,
  fills = false,
  composerId,
}: SessionTileProps) => {
  const t = useT(SessionsWebMessages)
  const session = useAtomValue(sessionAtom(id))
  const failed = useAtomValue(sessionsFailedAtom)
  if (session != null) {
    // Another session in the same tile starts afresh: its reading, its search, its errors.
    return (
      <LiveTile
        key={session.id}
        session={session}
        actions={actions}
        fills={fills}
        composerId={composerId}
      />
    )
  }
  return (
    <Frame fills={fills}>
      <CompactHeader title={t("tileTitle")} status={null} actions={actions} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
        {session === null ? (
          <p className="text-small text-secondary">{t("tileNotHeld")}</p>
        ) : failed ? (
          <Banner tone="danger">{t("conversationFailed")}</Banner>
        ) : (
          <SkeletonText lines={3} />
        )}
      </div>
    </Frame>
  )
}

/** Whether `element` shows on the screen: true until the browser tells otherwise. */
const useOnScreen = (element: RefObject<HTMLElement | null>) => {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    const target = element.current
    if (target === null || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry !== undefined) setShown(entry.isIntersecting)
    })
    observer.observe(target)
    return () => observer.disconnect()
  }, [element])
  return shown
}

const LiveTile = ({
  session,
  actions,
  fills,
  composerId,
}: {
  readonly session: Session
  readonly actions: ReactNode
  readonly fills: boolean
  readonly composerId: string | undefined
}) => {
  const id = session.id
  const t = useT(SessionsWebMessages)
  const send = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const interrupt = useAtomSet(interruptSessionAtom, { mode: "promiseExit" })
  const removeQueued = useAtomSet(removeQueuedMessageAtom, { mode: "promiseExit" })
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const lost = useAtomValue(connectionLostAtom)
  const [error, setError] = useState<Text | null>(null)
  const clearError = useCallback(() => setError(null), [])
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const onScreen = useOnScreen(frame)
  const reading = useSessionReading(session, scroller)
  const { items, turns, search, waiting, waitingAway, plan } = reading
  const toggleLine = useToggleLine()
  const lastReceipt = lastReceiptKeyOf(
    turns,
    reading.receipts,
    session.status === "running" || session.status === "waiting",
  )
  const rerun = useRerun(session, turns, reading.receipts)

  // `[`, `]`, `mod+f` and `r` of the session's page, here only while the focus is in this tile.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return
    const action = tileKeyAction({
      key: event.key,
      mod: event.metaKey || event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      typing: typingIn(event.target),
      searchable: turns.length > 0,
      receipt: lastReceipt !== null,
      rerun: rerun?.open === true,
    })
    if (action === null) return
    event.preventDefault()
    if (action === "rerun") void rerun?.run()
    else if (action === "receipt") {
      if (lastReceipt !== null) toggleLine(id, lastReceipt)
    } else if (action === "search") search.start()
    else reading.jump(action === "next" ? 1 : -1)
  }

  const sendText = async (message: string) =>
    failureTextOf(await send({ payload: { id, text: message } }))
  const onOptions = async (options: SessionOptions) =>
    setError(failureTextOf(await setOptions({ payload: { id, options } })))
  const answering = useRequestAnswer(id, { onFailure: setError })
  const conversationActions = useStableActions({ ...answering, openTurn: reading.showTurn })
  const lastMessage = lastMessageOf(items)
  const modeWords = t(
    MODES.find((mode) => mode.value === session.permissionMode)?.label ?? "modeDefault",
  )

  return (
    <ConversationSession value={id}>
      <RerunContext value={rerun}>
        <Frame fills={fills} onKeyDown={onKeyDown} frame={frame}>
          <CompactHeader
            title={session.title}
            status={
              // A session that never had a message says nothing yet.
              session.started || session.status !== "idle" ? (
                <>
                  <SessionStatus session={session} />
                  <ReceiptMark
                    receipt={session.receipt}
                    working={sessionActivityOf(session) === "working"}
                  />
                </>
              ) : null
            }
            actions={actions}
            folder={
              <p className="flex min-w-0 items-baseline gap-1 text-small text-secondary">
                <span className="shrink-0">{t("folder")}</span>
                {/* Its end tells a worktree apart: the start is cut. */}
                <code
                  className="min-w-0 truncate text-left font-mono text-primary/80 [direction:rtl]"
                  title={session.cwd}
                >
                  <bdi>{session.cwd}</bdi>
                </code>
                <span className="shrink-0 text-tertiary">
                  · {t("modeWords", { mode: modeWords })}
                </span>
              </p>
            }
            options={
              <OptionsControls
                session={session}
                size="sm"
                onChange={(next) => void onOptions(next)}
              />
            }
          />
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {/* The turns as a menu, and the search, which turns the bar into its field. */}
            <div className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle px-2">
              {search.open ? null : <TurnsMenu turns={turns} onPick={reading.showTurn} />}
              <span className={search.open ? "min-w-0 flex-1" : "ml-auto"}>
                <SearchField search={search} searchable={turns.length > 0} />
              </span>
            </div>
            {reading.entries === undefined ? (
              <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
                {reading.failed ? (
                  <Banner tone="danger">{t("conversationFailed")}</Banner>
                ) : (
                  <SkeletonText lines={3} />
                )}
              </div>
            ) : (
              <Seen when={onScreen}>
                <Conversation
                  session={session}
                  items={items}
                  turns={turns}
                  full={reading.full}
                  actions={conversationActions}
                  empty={
                    session.started ? (
                      <SkeletonText lines={3} />
                    ) : (
                      <p className="py-4 text-body text-secondary">
                        {t("newIntro", {
                          title: session.title,
                          where:
                            session.worktree?.branch ??
                            session.cwd.split("/").filter(Boolean).at(-1) ??
                            session.cwd,
                          mode: modeWords,
                        })}
                      </p>
                    )
                  }
                  scroller={scroller}
                  hit={reading.hit}
                  receipts={reading.receipts}
                />
              </Seen>
            )}
            <StatusStrip
              session={session}
              lastError={lastEndOf(items)?.error ?? null}
              onResume={() => void sendText(RESUME).then(setError)}
              onRetry={
                lastMessage === null ? null : () => void sendText(lastMessage).then(setError)
              }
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
              id={composerId}
              autoFocus={!session.started}
              actions={{
                send: sendText,
                stop: async () => failureTextOf(await interrupt({ payload: { id } })),
                removeQueued: async (message) =>
                  failureTextOf(await removeQueued({ payload: { id, message } })),
              }}
            />
          </div>
        </Frame>
      </RerunContext>
    </ConversationSession>
  )
}
