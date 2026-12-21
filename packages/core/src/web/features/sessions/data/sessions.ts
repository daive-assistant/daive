import {
  keyedAfter,
  type PermissionRequest,
  type RunningCommand,
  type Session,
  type SessionDraft,
  type SessionHoldup,
  type SessionTask,
  type Text,
} from "@daive/sdk/contracts"
import {
  connectionLostAtom,
  DaiveClient,
  heldSessionsAtom,
  type NavBadge,
  reconnecting,
  type SessionFacts,
  sessionAtom,
  sessionEntriesAtom,
} from "@daive/sdk/web"
import { Effect, Option, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { othersInCheckout } from "../../reviews/index.ts"
import { emptyFold, type Folded, foldOnto, sameValue } from "../model/conversationModel.ts"
import { type PendingState, pendingStateOf } from "../model/requests.ts"
import {
  LANDING_MS,
  placeOf,
  type Writing,
  type WritingPlace,
  writingOf,
} from "../model/rowsModel.ts"
import { openSessions, waitingCount } from "../model/sessionsModel.ts"
import { type Turn, turnsOf } from "../model/turnsModel.ts"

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
 * How many other open sessions work in the checkout of the session `id` (their changes show in
 * its review too): a number, so a session that moves elsewhere draws nothing again of its page.
 */
export const othersInCheckoutAtom = Atom.family((id: string) =>
  Atom.make((get): number => {
    const session = get(sessionAtom(id))
    return session == null ? 0 : othersInCheckout(session, get(openSessionsAtom))
  }),
)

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

/** `next`, or `before` itself when it holds the same, field by field. */
const keptIf = <A>(before: Option.Option<A>, next: A): A =>
  Option.isSome(before) && sameValue(before.value, next) ? before.value : next

/**
 * What a block of the conversation of the session `id` needs of it (`SessionFacts`): the same
 * object while they stay, whatever else of the session moves; `null` while it is not held.
 */
export const sessionFactsAtom = Atom.family((id: string) =>
  Atom.make((get): SessionFacts | null => {
    const session = get(sessionAtom(id))
    if (session == null) return null
    return keptIf(get.self<SessionFacts | null>(), {
      id: session.id,
      cwd: session.cwd,
      run: session.run,
      outputForm: session.outputForm ?? null,
    })
  }),
)

/** The key of `requestStateAtom`: a session and one of its requests. */
export const requestKey = (session: string, request: string) => `${session}\u0000${request}`

/**
 * Where the request of `key` (`requestKey`) stands while nobody answered it, and the request as
 * the session holds it now; it changes only when they do.
 */
export const requestStateAtom = Atom.family((key: string) => {
  const cut = key.indexOf("\u0000")
  const id = key.slice(0, cut)
  const request = key.slice(cut + 1)
  return Atom.make((get): PendingState => {
    const session = get(sessionAtom(id))
    return keptIf(
      get.self<PendingState>(),
      pendingStateOf(request, session ?? { pending: [], status: "idle" }),
    )
  })
})

/** Whether a request of the session `id` is parked: its notice is then said by its card. */
export const parkedRequestAtom = Atom.family((id: string) =>
  Atom.make(
    (get) =>
      get(sessionAtom(id))?.pending.some(
        (request: PermissionRequest) => request.parkedAt !== undefined,
      ) ?? false,
  ),
)

/** Whether the session `id` reads outside its folder (a confirm card warns of it). */
export const readOutsideAtom = Atom.family((id: string) =>
  Atom.make((get) => get(sessionAtom(id))?.readOutside ?? false),
)

const NO_TURNS: ReadonlyArray<Turn> = []

/** The turns of the session `id`, as `writingOf` reads them: folded again only when entries come. */
const writingTurnsAtom = Atom.family((id: string) =>
  Atom.make((get): ReadonlyArray<Turn> => {
    const conversation = get(conversationAtom(id))
    if (!AsyncResult.isSuccess(conversation)) return NO_TURNS
    const before = get.self<ReadonlyArray<Turn>>()
    return turnsOf(
      conversation.value.items,
      { underWay: false, cut: false },
      Option.getOrElse(before, () => NO_TURNS),
    )
  }),
)

/**
 * What Claude is writing in the session `id` (`writingOf`), and where it lands. A text kept once
 * its draft went is looked at again when it may have expired; one I stopped stays until my next
 * message.
 */
export const writingAtom = Atom.family((id: string) =>
  Atom.make((get): Writing | null => {
    const drafted = get(draftAtom(id))
    const draft = AsyncResult.isSuccess(drafted) ? drafted.value : null
    const turns = get(writingTurnsAtom(id))
    const now = Date.now()
    const writing = writingOf(Option.getOrNull(get.self<Writing | null>()), draft, turns, now)
    if (writing !== null && !writing.cut && (draft === null || draft.text.trim() === "")) {
      const timer = setTimeout(() => get.refreshSelf(), Math.max(0, writing.at + LANDING_MS - now))
      get.addFinalizer(() => clearTimeout(timer))
    }
    return writing
  }),
)

/** Where the block Claude writes in the session `id` lands: it changes only when it moves. */
export const writingPlaceAtom = Atom.family((id: string) =>
  Atom.make((get): WritingPlace | null =>
    placeOf(get(writingAtom(id)), Option.getOrNull(get.self<WritingPlace | null>())),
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

/** The run of the command I run myself in the session `id`, while one runs. */
export const sessionCommandRunAtom = Atom.family((id: string) =>
  Atom.make((get): string | null => {
    const command = get(sessionCommandAtom(id))
    return AsyncResult.isSuccess(command) && command.value !== null ? command.value.run : null
  }),
)

/** The request of Claude the command under way in the session `id` answers, if any. */
export const sessionCommandRequestAtom = Atom.family((id: string) =>
  Atom.make((get): string | null => {
    const command = get(sessionCommandAtom(id))
    return AsyncResult.isSuccess(command) && command.value !== null ? command.value.request : null
  }),
)

/** Whether a command of mine can start in the session `id`: none runs, and the server is reached. */
export const sessionCommandFreeAtom = Atom.family((id: string) =>
  Atom.make((get) => !get(connectionLostAtom) && get(sessionCommandRunAtom(id)) === null),
)

/** The tasks of a session as far as the server sent them, and what Claude waits on now. */
export interface HeldTasks {
  readonly tasks: ReadonlyMap<string, SessionTask>
  readonly holdup: SessionHoldup | null
}

const NO_TASKS: HeldTasks = { tasks: new Map(), holdup: null }

/**
 * The tasks of the session `id` (`WatchSessionTasks`): each change folded onto what was held
 * (`keyedAfter`), a reset forgetting it, so that a stream subscribed again starts right; the last
 * `holdup` kept.
 */
export const sessionTasksAtom = Atom.family((id: string) =>
  DaiveClient.runtime.atom(
    reconnecting(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchSessionTasks", { id })
        }),
      ),
    ).pipe(
      Stream.scan(
        (): HeldTasks => NO_TASKS,
        (held, change): HeldTasks => ({
          tasks: keyedAfter(held.tasks, change),
          holdup: change.holdup,
        }),
      ),
    ),
    { initialValue: NO_TASKS },
  ),
)

/**
 * What I am writing to the session `id`, kept across pages (not across reloads: persisted drafts
 * are P1).
 */
export const composerTextAtom = Atom.family((_id: string) => Atom.make("").pipe(Atom.keepAlive))

/**
 * The sessions whose conversation shows now, once per surface that draws it (`SessionBody`: its
 * page, a tile, a plugin's panel, a run's page): what arrives about them is read there, not toasted.
 */
export const shownSessionsAtom = Atom.make<ReadonlyArray<string>>([]).pipe(Atom.keepAlive)

/**
 * What the server refused last about the session `id` (an answer, its options), told above its
 * composer for a few seconds by every surface that draws it; `null` otherwise.
 */
export const sessionRefusedAtom = Atom.family((_id: string) => Atom.make<Text | null>(null))

export const sendToSessionAtom = DaiveClient.mutation("SendToSession")
export const answerPermissionAtom = DaiveClient.mutation("AnswerPermission")
export const retryPausedTurnAtom = DaiveClient.mutation("RetryPausedTurn")
export const interruptSessionAtom = DaiveClient.mutation("InterruptSession")
export const setSessionOptionsAtom = DaiveClient.mutation("SetSessionOptions")
export const removeQueuedMessageAtom = DaiveClient.mutation("RemoveQueuedMessage")
export const editQueuedMessageAtom = DaiveClient.mutation("EditQueuedMessage")
export const moveQueuedMessageAtom = DaiveClient.mutation("MoveQueuedMessage")
export const sendQueuedNowAtom = DaiveClient.mutation("SendQueuedNow")
export const releaseQueueAtom = DaiveClient.mutation("ReleaseQueue")
/** "Wake now": a session Claude put to sleep starts its turn now, my place, its mode. */
export const wakeSessionAtom = DaiveClient.mutation("WakeSession")
/** "Cancel the wake-up" and "Discard": the session no longer waits; Claude is not told. */
export const cancelSleepAtom = DaiveClient.mutation("CancelSleep")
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
export const stopSessionTaskAtom = DaiveClient.mutation("StopSessionTask")
export const backgroundSessionTaskAtom = DaiveClient.mutation("BackgroundSessionTask")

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

/**
 * My actions the session `id` is offered as subagents (`ListSessionSubagents`): read again each
 * time the `@agent-` list opens, since nothing keeps it once it closed.
 */
export const sessionSubagentsAtom = Atom.family((id: string) =>
  DaiveClient.query("ListSessionSubagents", { id }),
)

/** The badge of Sessions in the sidebar: how many sessions wait for me; none when nothing waits. */
export const waitingBadgeAtom = Atom.make((get): NavBadge | null => {
  const sessions = get(sessionsAtom)
  if (!AsyncResult.isSuccess(sessions)) return null
  const count = waitingCount(sessions.value)
  return count === 0 ? null : { count, tone: "waiting" }
})
