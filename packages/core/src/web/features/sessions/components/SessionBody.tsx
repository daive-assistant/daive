import type { Session, SessionOptions } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, SkeletonText } from "@daive/sdk/ui"
import {
  connectionLostAtom,
  failureTextOf,
  Seen,
  type SessionConversationProps,
  usePageContext,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { ArrowRight } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useRef } from "react"
import {
  composerTextAtom,
  interruptSessionAtom,
  removeQueuedMessageAtom,
  sendToSessionAtom,
  sessionAtom,
  sessionRefusedAtom,
  sessionsFailedAtom,
  setSessionOptionsAtom,
  shownSessionsAtom,
} from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { lastEndOf, lastMessageOf } from "../model/conversationModel.ts"
import { sessionPartOf } from "../model/pageContextModel.ts"
import { MODES } from "../model/sessionsModel.ts"
import { Composer } from "./composer/Composer.tsx"
import { Conversation } from "./conversation/Conversation.tsx"
import { ConversationSession } from "./conversation/folds.tsx"
import { requestAnchor } from "./conversation/RequestCard.tsx"
import { useStableActions } from "./conversation/SessionActions.tsx"
import { useRequestAnswer } from "./conversation/useRequestAnswer.ts"
import { OptionsControls } from "./session/OptionsButton.tsx"
import {
  ErrorStrip,
  PlanStrip,
  PluginStrips,
  StatusStrip,
  WaitingStrip,
} from "./session/Strips.tsx"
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
   * The reading of a surface whose own header moves through the turns and searches them (the
   * page, a tile); read here otherwise.
   */
  readonly reading?: SessionReading | undefined
  /** Whether the conversation is looked at (`Seen`): the page's Conversation tab, a tile on screen. */
  readonly seen?: boolean
  /** The `seq` of the entry the page was sent to (`?request=`, `?at=`): its slice is drawn. */
  readonly wanted?: number | null
}

/** What a new session suggests to start with on its page: a click sends it. */
const SUGGESTIONS = ["suggestExplain", "suggestTests", "suggestBranch"] as const

/** The message that picks up a cut answer, as the server sends it after a parked answer. */
const RESUME = "continue"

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

/** While it is drawn, the session `id` is looked at: what arrives about it is read, not toasted. */
const useShown = (id: string) => {
  const setShown = useAtomSet(shownSessionsAtom)
  useEffect(() => {
    setShown((shown) => [...shown, id])
    return () =>
      setShown((shown) => {
        const at = shown.indexOf(id)
        return at === -1 ? shown : shown.toSpliced(at, 1)
      })
  }, [id, setShown])
}

/**
 * A session Daive holds, drawn the same on its page, in a tile and in a plugin's panel: its
 * conversation, the strips above its composer, and the composer. It tells that the session shows
 * (`shownSessionsAtom`) wherever it is drawn. The surface around it (a header, a frame) is the
 * caller's.
 */
export const SessionBody = (props: SessionBodyProps) => {
  const t = useT(SessionsWebMessages)
  // This session alone: the body is not drawn again when another one moves.
  const session = useAtomValue(sessionAtom(props.session))
  const failed = useAtomValue(sessionsFailedAtom)
  useShown(props.session)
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
  const reading = useSessionReading(props.session)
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
}: BodyProps & { readonly reading: SessionReading }) => {
  const id = session.id
  const t = useT(SessionsWebMessages)
  const send = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const interrupt = useAtomSet(interruptSessionAtom, { mode: "promiseExit" })
  const removeQueued = useAtomSet(removeQueuedMessageAtom, { mode: "promiseExit" })
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const lost = useAtomValue(connectionLostAtom)
  const [refused, setRefused] = useAtom(sessionRefusedAtom(id))
  const clearRefused = useCallback(() => setRefused(null), [setRefused])
  const input = useRef<HTMLTextAreaElement>(null)
  const { entries, items, turns, waiting, waitingAway, plan, scroller } = reading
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

  const sendText = async (message: string) =>
    failureTextOf(await send({ payload: { id, text: message } }))
  const onOptions = async (next: SessionOptions) =>
    setRefused(failureTextOf(await setOptions({ payload: { id, options: next } })))
  const answering = useRequestAnswer(id, { onFailure: setRefused })
  const actions = useStableActions({ ...answering, openTurn: reading.showTurn })
  const lastMessage = lastMessageOf(items)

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
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-surface={surface}>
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
            />
          </Seen>
        )}
        <StatusStrip
          session={session}
          lastError={lastEndOf(items)?.error ?? null}
          onResume={() => void sendText(RESUME).then(setRefused)}
          onRetry={lastMessage === null ? null : () => void sendText(lastMessage).then(setRefused)}
        />
        {waiting === null || !waitingAway ? null : (
          <WaitingStrip
            count={session.pending.length}
            onGo={() => reveal(document.getElementById(requestAnchor(waiting.id)))}
          />
        )}
        {plan === null ? null : <PlanStrip plan={plan} />}
        <ErrorStrip error={refused} onDone={clearRefused} />
        <PluginStrips session={session} />
        <Composer
          session={session}
          connected={!lost}
          inputRef={input}
          id={composerId}
          placeholder={placeholder}
          // Only the page and a tile take the focus, and only while the session waits for its
          // first message; a panel's prefill puts the caret where it goes.
          autoFocus={surface !== "panel" && !session.started}
          actions={{
            send: sendText,
            stop: async () => failureTextOf(await interrupt({ payload: { id } })),
            removeQueued: async (message) =>
              failureTextOf(await removeQueued({ payload: { id, message } })),
          }}
        />
      </div>
    </ConversationSession>
  )
}
