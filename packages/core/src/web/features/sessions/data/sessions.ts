import type { RunningCommand, Session, SessionDraft, SessionEntry } from "@daive/sdk/contracts"
import { DaiveClient, heldSessionsAtom, type NavBadge, reconnecting } from "@daive/sdk/web"
import { Effect, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { openSessions, waitingCount } from "../model/sessionsModel.ts"

/** The sessions Daive holds, the latest first: the SDK's, shared with the plugins. */
export const sessionsAtom = heldSessionsAtom

/**
 * The open sessions, as the sidebar lists them: under way, waiting for me or with a
 * live process, waiting for me first. Empty until the sessions are read.
 */
export const openSessionsAtom = Atom.make((get): ReadonlyArray<Session> => {
  const sessions = get(sessionsAtom)
  return AsyncResult.isSuccess(sessions) ? openSessions(sessions.value) : []
})

/**
 * The entries `watch` gives, folded, subscribed again once the connection is back. The server
 * replays the whole conversation on every subscription, so each one folds from nothing; but only
 * the first shows that nothing: a later one keeps what is shown until its replay comes, so that a
 * lost connection never empties the conversation.
 */
export const foldedConversation = <E, R>(
  watch: Stream.Stream<SessionEntry, E, R>,
): Stream.Stream<ReadonlyArray<SessionEntry>, E, R> =>
  Stream.suspend(() => {
    let subscriptions = 0
    return reconnecting(
      Stream.suspend(() => {
        const folded = watch.pipe(
          // By chunk: a replay of a long conversation is one render, not one per entry.
          Stream.chunks,
          Stream.scan(
            (): ReadonlyArray<SessionEntry> => [],
            (entries, chunk: ReadonlyArray<SessionEntry>) => [...entries, ...chunk],
          ),
        )
        return subscriptions++ === 0 ? folded : Stream.drop(folded, 1)
      }),
    )
  })

/** The conversation of the session `id`, as far as the server sent it. */
export const conversationAtom = Atom.family((id: string) =>
  DaiveClient.runtime.atom(
    foldedConversation(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchSession", { id })
        }),
      ),
    ),
  ),
)

const NO_DRAFT: SessionDraft | null = null

/** The block Claude is writing in the session `id`, whole, at most 10 times a second. */
export const draftAtom = Atom.family((id: string) =>
  DaiveClient.runtime.atom(
    reconnecting(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchSessionDraft", { id })
        }),
      ),
    ),
    { initialValue: NO_DRAFT },
  ),
)

const NO_COMMAND: RunningCommand | null = null

/** The command I run myself in the session `id`, with what it printed so far; `null` while none runs. */
export const sessionCommandAtom = Atom.family((id: string) =>
  DaiveClient.runtime.atom(
    reconnecting(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchSessionCommand", { id })
        }),
      ),
    ),
    { initialValue: NO_COMMAND },
  ),
)

/**
 * What I am writing to the session `id`, kept across pages (not across reloads: persisted drafts
 * are P1).
 */
export const composerTextAtom = Atom.family((_id: string) => Atom.make("").pipe(Atom.keepAlive))

/**
 * The sessions whose conversation a panel shows outside their page (Daive's assistant, a plugin's
 * Author, a run's page), once per panel: what arrives about them is read there, not toasted.
 */
export const shownSessionsAtom = Atom.make<ReadonlyArray<string>>([]).pipe(Atom.keepAlive)

export const sendToSessionAtom = DaiveClient.mutation("SendToSession")
export const answerPermissionAtom = DaiveClient.mutation("AnswerPermission")
export const retryPausedTurnAtom = DaiveClient.mutation("RetryPausedTurn")
export const interruptSessionAtom = DaiveClient.mutation("InterruptSession")
export const setSessionOptionsAtom = DaiveClient.mutation("SetSessionOptions")
export const removeQueuedMessageAtom = DaiveClient.mutation("RemoveQueuedMessage")
export const closeSessionAtom = DaiveClient.mutation("CloseSession")
export const resumeSessionAtom = DaiveClient.mutation("ResumeSession")
export const listPastSessionsAtom = DaiveClient.mutation("ListPastSessions")
export const runCommandAtom = DaiveClient.mutation("RunCommand")
/**
 * The secret a tool asks me to type (`PermissionRequest.secret`), written to the vault from its
 * card, before the card answers: the value never goes through the answer nor the conversation.
 */
export const setRequestedSecretAtom = DaiveClient.mutation("SetPluginSecret")
export const stopCommandAtom = DaiveClient.mutation("StopCommand")

/** The key of `sessionPathsAtom`: a session and what follows its `@`. */
export const sessionPathsKey = (id: string, query: string) => `${id}\u0000${query}`

/**
 * What `@` completes in the session of `key` (`sessionPathsKey`): one read per query, interrupted
 * once the composer moved on to another.
 */
export const sessionPathsAtom = Atom.family((key: string) => {
  const cut = key.indexOf("\u0000")
  return DaiveClient.query("ListSessionPaths", { id: key.slice(0, cut), query: key.slice(cut + 1) })
})

/** The badge of Sessions in the sidebar: how many sessions wait for me; none when nothing waits. */
export const waitingBadgeAtom = Atom.make((get): NavBadge | null => {
  const sessions = get(sessionsAtom)
  if (!AsyncResult.isSuccess(sessions)) return null
  const count = waitingCount(sessions.value)
  return count === 0 ? null : { count, tone: "waiting" }
})
