import {
  isPaused,
  type PermissionDecision,
  type SessionOptions,
  type Text,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, SkeletonText } from "@daive/sdk/ui"
import {
  connectionLostAtom,
  failureTextOf,
  type NewSession,
  Seen,
  type SessionConversationProps,
  usePageContext,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  answerPermissionAtom,
  composerTextAtom,
  conversationAtom,
  interruptSessionAtom,
  removeQueuedMessageAtom,
  sendToSessionAtom,
  sessionAtom,
  sessionsFailedAtom,
  setSessionOptionsAtom,
  shownSessionsAtom,
} from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { type Item, lastEndOf, lastMessageOf } from "../model/conversationModel.ts"
import { sessionPartOf } from "../model/pageContextModel.ts"
import { fullTurns } from "../model/turnsModel.ts"
import { Composer } from "./composer/Composer.tsx"
import { Conversation } from "./conversation/Conversation.tsx"
import { ConversationSession, openedTurnsAtom, useOpenLine } from "./conversation/folds.tsx"
import { useStableActions } from "./conversation/SessionActions.tsx"
import { OptionsControls } from "./session/SessionTop.tsx"
import { ErrorStrip, StatusStrip } from "./session/Strips.tsx"
import { useReceipts, useTurns } from "./session/useSessionReading.ts"

/**
 * A session's conversation and its composer, without the page around them (`Host.
 * SessionConversation`): what a plugin shows in a panel of its own, e.g. the agents' Author.
 * Requests are answered in place, the composer's draft is kept while away, and `prefill` puts a
 * text in the composer, the caret at its end. Given a `NewSession` instead of an id, the
 * conversation shows before its session exists: the first message I send makes it.
 */
export const SessionConversation = (props: SessionConversationProps) =>
  typeof props.session === "string" ? (
    <LiveConversation {...props} session={props.session} />
  ) : (
    <NewConversation {...props} session={props.session} />
  )

/** Before the first message: what the session is for, and messages sent in one click. */
const Welcome = ({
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
                onClick={() => onSuggestion(suggestion)}
                className="w-full rounded-lg border border-default px-3 py-2 text-left text-body text-primary transition-colors hover:border-tint-violet-line hover:bg-tint-violet focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60"
              >
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** `prefill` goes into the composer kept under `key` once per prefill's key, the caret at its end. */
const usePrefill = (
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
 * A conversation whose session is not made yet: its intro, its suggestions and its composer. The
 * first message I send makes the session (`create`), goes into it, and the surface shows it
 * (`onCreated`). A session made but whose message did not go is kept for the next try.
 */
const NewConversation = ({
  session: { key, create, onCreated },
  intro,
  suggestions = [],
  prefill,
  placeholder,
}: Omit<SessionConversationProps, "session"> & { readonly session: NewSession }) => {
  const send = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const lost = useAtomValue(connectionLostAtom)
  const [error, setError] = useState<Text | null>(null)
  const [sending, setSending] = useState(false)
  const made = useRef<Promise<{ readonly session: string } | { readonly failure: Text }> | null>(
    null,
  )
  const input = useRef<HTMLTextAreaElement>(null)
  const textKey = `new:${key}`
  usePrefill(textKey, prefill, input)

  /** The session made once, for every message sent before it shows; made again after a failure. */
  const sessionOf = () => {
    if (made.current === null) {
      made.current = create().then((result) => {
        if ("failure" in result) made.current = null
        return result
      })
    }
    return made.current
  }

  const sendFirst = async (message: string): Promise<Text | null> => {
    setSending(true)
    const result = await sessionOf()
    if ("failure" in result) {
      setSending(false)
      return result.failure
    }
    const failure = failureTextOf(await send({ payload: { id: result.session, text: message } }))
    setSending(false)
    if (failure === null) onCreated(result.session)
    return failure
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <div className="@container h-full overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-gutter:stable]">
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            <Welcome
              intro={intro}
              suggestions={suggestions}
              disabled={lost || sending}
              onSuggestion={(suggestion) => void sendFirst(suggestion).then(setError)}
            />
          </div>
        </div>
      </div>
      <ErrorStrip error={error} onDone={() => setError(null)} />
      <Composer
        session={null}
        textKey={textKey}
        connected={!lost}
        inputRef={input}
        placeholder={placeholder}
        actions={{
          send: sendFirst,
          stop: async () => null,
          removeQueued: async () => null,
        }}
      />
    </div>
  )
}

const NO_ITEMS: ReadonlyArray<Item> = []

const LiveConversation = ({
  session: id,
  intro,
  suggestions = [],
  prefill,
  onTurnEnded,
  options = false,
  placeholder,
}: Omit<SessionConversationProps, "session"> & { readonly session: string }) => {
  const t = useT(SessionsWebMessages)
  // This session alone: the conversation is not drawn again when another one moves.
  const found = useAtomValue(sessionAtom(id))
  const failed = useAtomValue(sessionsFailedAtom)
  // The entries alone: what Claude is writing is read by its block, never here.
  const conversation = useAtomValue(conversationAtom(id))
  const send = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const answer = useAtomSet(answerPermissionAtom, { mode: "promiseExit" })
  const interrupt = useAtomSet(interruptSessionAtom, { mode: "promiseExit" })
  const removeQueued = useAtomSet(removeQueuedMessageAtom, { mode: "promiseExit" })
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const setShown = useAtomSet(shownSessionsAtom)
  const lost = useAtomValue(connectionLostAtom)
  const [error, setError] = useState<Text | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)

  const session = found ?? undefined
  const folded = AsyncResult.isSuccess(conversation) ? conversation.value : undefined
  const entries = folded?.entries
  const items = folded?.items ?? NO_ITEMS
  const underWay = session?.status === "running" || session?.status === "waiting"
  const paused = session !== undefined && isPaused(session)
  const turns = useTurns(items, { underWay, paused, cut: session?.status === "interrupted" })
  const receipts = useReceipts(session, entries, turns)
  const opened = useAtomValue(openedTurnsAtom(id))
  const openLine = useOpenLine()
  const openTurn = useCallback((key: string) => openLine(id, key), [openLine, id])
  const full = useMemo(() => fullTurns(turns, opened, null), [turns, opened])
  usePageContext(session === undefined ? null : sessionPartOf(session, turns))

  // Shown here, the session is looked at: what arrives about it is read, not toasted.
  useEffect(() => {
    setShown((shown) => [...shown, id])
    return () =>
      setShown((shown) => {
        const at = shown.indexOf(id)
        return at === -1 ? shown : shown.toSpliced(at, 1)
      })
  }, [id, setShown])

  usePrefill(id, prefill, input)

  // An answer that ended: the plugin reads what changed.
  const working = session?.status === "running" || session?.status === "waiting"
  const wasWorking = useRef(working)
  useEffect(() => {
    if (wasWorking.current && !working) onTurnEnded?.()
    wasWorking.current = working
  }, [working, onTurnEnded])

  const sendText = async (message: string) =>
    failureTextOf(await send({ payload: { id, text: message } }))
  const onOptions = async (options: SessionOptions) =>
    setError(failureTextOf(await setOptions({ payload: { id, options } })))
  const actions = useStableActions({
    answer: async (requestId: string, decision: PermissionDecision) =>
      failureTextOf(await answer({ payload: { id, requestId, decision } })),
    planApproved: () => void onOptions({ permissionMode: "auto" }),
    openTurn,
  })

  if (session === undefined) {
    return failed ? (
      <Banner tone="danger">{t("conversationFailed")}</Banner>
    ) : (
      <div className="flex flex-col gap-4 p-4">
        <SkeletonText lines={3} />
      </div>
    )
  }

  const lastMessage = lastMessageOf(items)

  const empty = session.started ? (
    <div className="flex flex-col gap-4">
      <SkeletonText lines={3} />
    </div>
  ) : (
    <Welcome
      intro={intro}
      suggestions={suggestions}
      disabled={lost}
      onSuggestion={(suggestion) => void sendText(suggestion).then(setError)}
    />
  )

  return (
    <ConversationSession value={id}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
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
          AsyncResult.isFailure(conversation) ? (
            <div className="p-4">
              <Banner tone="danger">{t("conversationFailed")}</Banner>
            </div>
          ) : (
            <div className="flex flex-1 flex-col gap-4 p-4">
              <SkeletonText lines={3} />
            </div>
          )
        ) : (
          <Seen when>
            <Conversation
              session={session}
              items={items}
              turns={turns}
              full={full}
              actions={actions}
              empty={empty}
              scroller={scroller}
              hit={null}
              receipts={receipts}
            />
          </Seen>
        )}
        <StatusStrip
          session={session}
          lastError={lastEndOf(items)?.error ?? null}
          onResume={() => void sendText("continue").then(setError)}
          onRetry={lastMessage === null ? null : () => void sendText(lastMessage).then(setError)}
        />
        <ErrorStrip error={error} onDone={() => setError(null)} />
        <Composer
          session={session}
          connected={!lost}
          inputRef={input}
          placeholder={placeholder}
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
