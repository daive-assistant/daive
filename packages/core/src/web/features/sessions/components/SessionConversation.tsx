import type { Text } from "@daive/sdk/contracts"
import {
  connectionLostAtom,
  failureTextOf,
  type NewSession,
  type SessionConversationProps,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { useCallback, useRef, useState } from "react"
import { sendToSessionAtom } from "../data/sessions.ts"
import { Composer } from "./composer/Composer.tsx"
import { RefusedLine } from "./now/NowDock.tsx"
import { SessionBody, usePrefill, Welcome } from "./SessionBody.tsx"

/**
 * A session's conversation and its composer, without the page around them (`Host.
 * SessionConversation`): what a plugin shows in a panel of its own, e.g. the agents' Author, and
 * a run's page. Given an id, it is the session's body as its page draws it (`SessionBody`,
 * `surface="panel"`). Given a `NewSession` instead, the conversation shows before its session
 * exists: the first message I send makes it.
 */
export const SessionConversation = (props: SessionConversationProps) =>
  typeof props.session === "string" ? (
    <SessionBody {...props} session={props.session} surface="panel" />
  ) : (
    <NewConversation {...props} session={props.session} />
  )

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
  const clearError = useCallback(() => setError(null), [])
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
      {/* Its refusal on the same line « Now » as a session's, for a few seconds. */}
      <RefusedLine refused={error} onDone={clearError} />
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
          editQueued: async () => null,
          moveQueued: async () => null,
          sendQueuedNow: async () => null,
          releaseQueue: async () => null,
        }}
      />
    </div>
  )
}
