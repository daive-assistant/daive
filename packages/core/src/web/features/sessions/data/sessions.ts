import type { RunningCommand, Session, SessionDraft } from "@daive/sdk/contracts"
import {
  DaiveClient,
  heldSessionsAtom,
  type NavBadge,
  reconnecting,
  sessionAtom,
  sessionEntriesAtom,
} from "@daive/sdk/web"
import { Effect, Option, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { emptyFold, type Folded, foldOnto } from "../model/conversationModel.ts"
import { openSessions, waitingCount } from "../model/sessionsModel.ts"

/** The sessions Daive holds, the latest first: the SDK's, shared with the plugins. */
export const sessionsAtom = heldSessionsAtom

/** One session, as the SDK gives it: it changes only when that session does. */
export { sessionAtom }

/** Whether the sessions could not be read: a page that reads one session says it. */
export const sessionsFailedAtom = Atom.make((get) => AsyncResult.isFailure(get(sessionsAtom)))

/**
 * The open sessions, as the sidebar lists them: under way, waiting for me or with a
 * live process, waiting for me first. Empty until the sessions are read.
 */
export const openSessionsAtom = Atom.make((get): ReadonlyArray<Session> => {
  const sessions = get(sessionsAtom)
  return AsyncResult.isSuccess(sessions) ? openSessions(sessions.value) : []
})

/**
 * Whether the session `id` was opened by an action (it has a run and an origin; "New session"
 * has none): its first message is what that action sent, never mine.
 */
const promptFromActionAtom = Atom.family((id: string) =>
  Atom.make((get) => {
    const session = get(sessionAtom(id))
    return session != null && session.run !== null && session.origin !== null
  }),
)

/** How long a folded conversation stays without a reader: going away and back reads nothing. */
const CONVERSATION_IDLE = "1 minute"

/**
 * The conversation of the session `id`, folded into its items as far as the server sent it:
 * each batch folds onto the last (`foldOnto`), so that an item nothing touched stays the object it
 * was, and a replay keeps the items it did not change. Alive a minute without a reader.
 */
export const conversationAtom = Atom.family((id: string) =>
  Atom.make((get) => {
    const entries = get(sessionEntriesAtom(id))
    const promptFromAction = get(promptFromActionAtom(id))
    if (!AsyncResult.isSuccess(entries)) {
      return AsyncResult.map(entries, (all) => foldOnto(emptyFold({ promptFromAction }), all))
    }
    const self = get.self<AsyncResult.AsyncResult<Folded, unknown>>()
    const shown =
      Option.isSome(self) &&
      AsyncResult.isSuccess(self.value) &&
      self.value.value.promptFromAction === promptFromAction
        ? self.value
        : null
    const folded = foldOnto(shown?.value ?? emptyFold({ promptFromAction }), entries.value)
    return shown !== null && folded === shown.value && shown.waiting === entries.waiting
      ? shown
      : AsyncResult.success(folded, { waiting: entries.waiting })
  }).pipe(Atom.setIdleTTL(CONVERSATION_IDLE)),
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
