import type { PermissionDecision, Session, SessionOptions, Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, SkeletonText } from "@daive/sdk/ui"
import { connectionLostAtom, failureTextOf, type SessionTileProps } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Sparkles } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useCallback, useRef, useState } from "react"
import {
  answerPermissionAtom,
  interruptSessionAtom,
  removeQueuedMessageAtom,
  sendToSessionAtom,
  sessionsAtom,
  setSessionOptionsAtom,
} from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { lastEndOf, lastMessageOf } from "../model/conversationModel.ts"
import { MODES } from "../model/sessionsModel.ts"
import { tileKeyAction } from "../model/tileKeys.ts"
import { Composer } from "./composer/Composer.tsx"
import { Conversation } from "./conversation/Conversation.tsx"
import { ConversationSession } from "./conversation/folds.tsx"
import { requestAnchor } from "./conversation/RequestCard.tsx"
import { SessionStatus } from "./SessionStatus.tsx"
import { OptionsControls } from "./session/SessionTop.tsx"
import { ErrorStrip, PlanStrip, StatusStrip, WaitingStrip } from "./session/Strips.tsx"
import { TurnsBar } from "./session/TurnsBar.tsx"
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
  children,
}: {
  readonly fills: boolean
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
  readonly children: ReactNode
}) => (
  // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the conversation inside it, scoped to it; each has its own control too.
  <div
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
  const sessions = useAtomValue(sessionsAtom)
  const session = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((one) => one.id === id)
    : undefined
  if (session !== undefined) {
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
        {AsyncResult.isSuccess(sessions) ? (
          <p className="text-small text-secondary">{t("tileNotHeld")}</p>
        ) : AsyncResult.isFailure(sessions) ? (
          <Banner tone="danger">{t("conversationFailed")}</Banner>
        ) : (
          <SkeletonText lines={3} />
        )}
      </div>
    </Frame>
  )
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
  const answer = useAtomSet(answerPermissionAtom, { mode: "promiseExit" })
  const interrupt = useAtomSet(interruptSessionAtom, { mode: "promiseExit" })
  const removeQueued = useAtomSet(removeQueuedMessageAtom, { mode: "promiseExit" })
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const lost = useAtomValue(connectionLostAtom)
  const [error, setError] = useState<Text | null>(null)
  const clearError = useCallback(() => setError(null), [])
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const reading = useSessionReading(session, scroller, {
    promptFromAction: session.run !== null && session.origin !== null,
  })
  const { items, turns, search, waiting, waitingAway, plan } = reading

  // `[`, `]` and `mod+f` of the session's page, here only while the focus is in this tile.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return
    const action = tileKeyAction({
      key: event.key,
      mod: event.metaKey || event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      typing: typingIn(event.target),
      searchable: turns.length > 0,
    })
    if (action === null) return
    event.preventDefault()
    if (action === "search") search.start()
    else reading.jump(action === "next" ? 1 : -1)
  }

  const sendText = async (message: string) =>
    failureTextOf(await send({ payload: { id, text: message } }))
  const onAnswer = async (requestId: string, decision: PermissionDecision) =>
    failureTextOf(await answer({ payload: { id, requestId, decision } }))
  const onOptions = async (options: SessionOptions) =>
    setError(failureTextOf(await setOptions({ payload: { id, options } })))
  const lastMessage = lastMessageOf(items)
  const modeWords = t(
    MODES.find((mode) => mode.value === session.permissionMode)?.label ?? "modeDefault",
  )

  return (
    <ConversationSession value={id}>
      <Frame fills={fills} onKeyDown={onKeyDown}>
        <CompactHeader
          title={session.title}
          status={
            // A session that never had a message says nothing yet.
            session.started || session.status !== "idle" ? (
              <SessionStatus session={session} />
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
          <TurnsBar turns={turns} onPick={reading.showTurn} search={search} />
          {reading.entries === undefined ? (
            <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
              {reading.failed ? (
                <Banner tone="danger">{t("conversationFailed")}</Banner>
              ) : (
                <SkeletonText lines={3} />
              )}
            </div>
          ) : (
            <Conversation
              session={session}
              items={items}
              turns={turns}
              full={reading.full}
              draft={reading.draft}
              onAnswer={onAnswer}
              onPlanApproved={() => void onOptions({ permissionMode: "auto" })}
              onOpenTurn={reading.showTurn}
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
            />
          )}
          <StatusStrip
            session={session}
            lastError={lastEndOf(items)?.error ?? null}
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
    </ConversationSession>
  )
}
