import { randomUUID } from "node:crypto"
import { Refused, type SessionSummary } from "@daive/sdk/contracts"
import { SessionEdits, Sessions, Workspaces } from "@daive/sdk/server"
import {
  type Cause,
  Context,
  Deferred,
  Effect,
  FiberMap,
  FileSystem,
  Layer,
  Option,
  Path,
  Queue,
  Stream,
  SubscriptionRef,
} from "effect"
import { VsCodeMessages } from "../../messages.ts"
import type { FromEditor } from "../../shared/companion.ts"
import type { EditorAsk, EditorWindow, OpenAt, Problems } from "../../shared/index.ts"
import { type CompanionConnection, CompanionSocket } from "../adapters/CompanionSocket.ts"
import {
  folderHolding,
  heldFolderOf,
  mentionOf,
  type PageClient,
  type SessionPlace,
  sessionsIn,
  takerOf,
} from "../domain/asks.ts"
import {
  forgetSession,
  forgetWindow,
  type ProblemsBySession,
  problemsFor,
  reportProblems,
  turnStarted,
} from "../domain/problems.ts"
import { trailMessagesOf } from "../domain/trail.ts"
import { CompanionPackage } from "./CompanionPackage.ts"

/** How long an `Open` may wait for its answer before it is a failure. */
const OPEN_ANSWER_WITHIN = "2 seconds"
/** How long after `code` an extension may still connect on the folder and be sent the `Open`. */
const CONNECT_WITHIN = 5_000
/** The same beside the conversation, where the window connects once the page framed it. */
const CONNECT_BESIDE_WITHIN = 30_000
/** How long an ask waits for a page of Daive before the window says to open one. */
const PAGE_WITHIN = 3_000
/** How often what waits looks again. */
const LOOK_EVERY = "100 millis"
/** The edits of a session sent together: those that came within this, or this many. */
const TRAIL_WITHIN = "50 millis"
const TRAIL_AT_ONCE = 256

/** The word of `vscode.companion` a window says when no page of Daive takes its ask. */
export const SAY_OPEN_DAIVE_FIRST = "openDaiveFirst"
/** The word it says when no session of Daive works in its folder. */
export const SAY_NO_SESSION = "noSession"
/** Every word the server asks a window to say: each is in the package's `words.json`. */
export const SAID_WORDS = [SAY_OPEN_DAIVE_FIRST, SAY_NO_SESSION] as const

/** A connected window, as its extension last said. */
interface Window {
  readonly connection: CompanionConnection
  readonly window: string
  readonly beside: boolean
  readonly companion: string
  /** Its folders, resolved. */
  readonly folders: ReadonlyArray<string>
  /** The first of them this Daive holds. */
  readonly folder: string
  readonly file: string | null
  readonly unsaved: number
  readonly busy: boolean
}

/** What an `Open` came to: answered, or overtaken by a later one to the same window. */
type Answer =
  | { readonly _tag: "Opened"; readonly ok: boolean; readonly gone: boolean }
  | { readonly _tag: "Superseded" }

/** A page of Daive that listens, and where its asks go. */
interface Client {
  readonly queues: Set<Queue.Queue<EditorAsk, Cause.Done>>
  focusedAt: number | null
  openedAt: number
}

/** The windows of VS Code whose Daive extension is connected: what they ask, what they are told. */
export class Companions extends Context.Service<
  Companions,
  {
    /** The folder of the rendezvous. */
    readonly rendezvous: string
    /** The connected windows, at once and then at every change. */
    readonly windows: Stream.Stream<ReadonlyArray<EditorWindow>>
    /** Whether a window beside the conversation is busy (a terminal's command, a debugger), now and at every change. */
    readonly busy: Stream.Stream<boolean>
    /**
     * Shows `at` in the window that holds `folder`, mine or the one beside the conversation
     * (`beside`): at once when one is connected, its answer awaited 2 s; else in the one that
     * connects within 5 s (30 s beside), unawaited. Refused when the window does not answer, or
     * could not show it.
     */
    readonly open: (
      folder: string,
      at: OpenAt,
      focus: boolean,
      beside?: boolean,
    ) => Effect.Effect<void, Refused>
    /** What the windows ask of the page `client`, for as long as it listens. */
    readonly asks: (client: string) => Stream.Stream<EditorAsk>
    /** The page `client` got the focus, or became visible: the next ask is its. */
    readonly focused: (client: string) => Effect.Effect<void>
    /**
     * The errors an open window sees on the lines Claude wrote in `session`'s files, at once and
     * then at every change: replaced at each message of a window, emptied when a turn starts.
     */
    readonly problems: (session: string) => Stream.Stream<Problems>
  }
>()("vscode/Companions") {
  static readonly layer = Layer.effect(
    Companions,
    Effect.gen(function* () {
      const socket = yield* CompanionSocket
      const companion = yield* CompanionPackage
      const workspaces = yield* Workspaces
      const sessions = yield* Sessions
      const edits = yield* SessionEdits
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const scope = yield* Effect.scope

      const windows = yield* SubscriptionRef.make<ReadonlyMap<number, Window>>(new Map())
      const pending = new Map<
        number,
        { readonly window: number; readonly answer: Deferred.Deferred<Answer> }
      >()
      const clients = new Map<string, Client>()
      /** What follows each connected window's sessions, by connection. */
      const followers = yield* FiberMap.make<number>()
      let order = 0
      const nextOrder = () => ++order
      /** The problems the windows see, by session; in memory only. */
      const problems = yield* SubscriptionRef.make<ProblemsBySession>(new Map())
      /** The files Claude's edits of each session touched, resolved: whose problems are its. */
      const touched = new Map<string, Set<string>>()

      /** `folder` with its links followed; as it is when it cannot be. */
      const real = (folder: string) =>
        fs.realPath(folder).pipe(Effect.orElseSucceed(() => path.resolve(folder)))

      /** The sessions as a window's list reads them, their folders resolved. */
      const placesOf = (all: ReadonlyArray<SessionSummary>) =>
        Effect.forEach(all, (session) =>
          Effect.map(
            real(session.cwd),
            (cwd): SessionPlace => ({ id: session.id, cwd, updatedAt: session.updatedAt }),
          ),
        )

      /** Every folder this Daive holds: its workspaces, their worktrees, its sessions' folders. */
      const heldFolders = Effect.gen(function* () {
        const all = yield* workspaces.list
        const worktrees = yield* Effect.forEach(all, (workspace) =>
          workspaces.git(workspace.id).pipe(
            Effect.map((git) => git.worktrees.map((worktree) => worktree.path)),
            Effect.orElseSucceed(() => []),
          ),
        )
        const places = yield* placesOf(yield* sessions.list)
        return yield* Effect.forEach(
          [
            ...all.filter((workspace) => workspace.available).map((workspace) => workspace.path),
            ...worktrees.flat(),
            ...places.map((place) => place.cwd),
          ],
          real,
        )
      })

      const update = (id: number, f: (window: Window) => Window) =>
        SubscriptionRef.update(windows, (all) => {
          const window = all.get(id)
          if (window === undefined) return all
          return new Map(all).set(id, f(window))
        })

      /** Says `key` in `window`'s status bar. */
      const say = (window: Window, key: string, params: Readonly<Record<string, string>> = {}) =>
        window.connection.send({ _tag: "Say", key, params })

      /**
       * Hands `ask` to the page that takes it (`takerOf`); with none within 3 s, the window says
       * to open Daive first and the ask is forgotten.
       */
      const deliver = (window: Window, ask: EditorAsk) =>
        Effect.gen(function* () {
          const deadline = Date.now() + PAGE_WITHIN
          while (true) {
            const taker = takerOf(
              [...clients].map(
                ([client, state]): PageClient => ({
                  client,
                  open: state.queues.size,
                  focusedAt: state.focusedAt,
                  openedAt: state.openedAt,
                }),
              ),
            )
            const queues = taker === null ? undefined : clients.get(taker)?.queues
            if (queues !== undefined && queues.size > 0) {
              for (const queue of queues) yield* Queue.offer(queue, ask)
              return
            }
            if (Date.now() >= deadline) return yield* say(window, SAY_OPEN_DAIVE_FIRST)
            yield* Effect.sleep(LOOK_EVERY)
          }
        }).pipe(Effect.forkIn(scope), Effect.asVoid)

      const hello = (
        connection: CompanionConnection,
        message: Extract<FromEditor, { readonly _tag: "Hello" }>,
      ) =>
        Effect.gen(function* () {
          const folders = yield* Effect.forEach(message.folders, real)
          const folder = heldFolderOf(folders, yield* heldFolders)
          if (folder === null) {
            yield* connection.send({ _tag: "Bye", reason: "folder" })
            return yield* connection.close
          }
          yield* SubscriptionRef.update(windows, (all) =>
            new Map(all).set(connection.id, {
              connection,
              window: message.window,
              beside: message.beside,
              companion: message.companion,
              folders,
              folder,
              file: null,
              unsaved: 0,
              busy: false,
            }),
          )
          yield* connection.send({ _tag: "Welcome", v: 1, project: socket.project })
          yield* FiberMap.run(followers, connection.id, follow(connection, folder))
        })

      /**
       * The edits of `session` for one window: replayed by the core, then as they come, in `Trail`
       * messages of 512 KiB at most, `reset` on the first. Nothing is kept here.
       */
      const trailOf = (
        connection: CompanionConnection,
        session: string,
        titles: ReadonlyMap<string, string>,
      ) =>
        Effect.gen(function* () {
          let reset = true
          yield* edits.watch(session).pipe(
            Stream.groupedWithin(TRAIL_AT_ONCE, TRAIL_WITHIN),
            Stream.runForEach((group) =>
              Effect.gen(function* () {
                const files = touched.get(session) ?? new Set<string>()
                for (const edit of group) files.add(yield* real(edit.file))
                touched.set(session, files)
                const messages = trailMessagesOf(session, titles.get(session) ?? "", group, reset)
                reset = false
                for (const message of messages) yield* connection.send(message)
              }),
            ),
          )
        }).pipe(Effect.ignore)

      /**
       * Follows the sessions held in `folder` (4 at most, the latest first) for one window: a trail
       * for each, started as a session comes, stopped as it leaves.
       */
      const follow = (connection: CompanionConnection, folder: string) =>
        Effect.gen(function* () {
          const trails = yield* FiberMap.make<string>()
          const titles = new Map<string, string>()
          yield* sessions.changes.pipe(
            Stream.runForEach((all) =>
              Effect.gen(function* () {
                for (const session of all) titles.set(session.id, session.title)
                const held = sessionsIn(folder, yield* placesOf(all))
                for (const [id] of [...trails]) {
                  if (!held.includes(id)) yield* FiberMap.remove(trails, id)
                }
                for (const id of held) {
                  yield* FiberMap.run(trails, id, trailOf(connection, id, titles), {
                    onlyIfMissing: true,
                  })
                }
              }),
            ),
          )
        }).pipe(Effect.scoped)

      const message = (connection: CompanionConnection, message: FromEditor) =>
        Effect.gen(function* () {
          if (message._tag === "Hello") return yield* hello(connection, message)
          const window = (yield* SubscriptionRef.get(windows)).get(connection.id)
          // Nothing but a hello before the welcome.
          if (window === undefined) return
          switch (message._tag) {
            case "At":
              return yield* update(connection.id, (one) => ({
                ...one,
                file: message.file,
                unsaved: message.unsaved,
                busy: message.busy,
              }))
            case "Opened": {
              const waiting = pending.get(message.n)
              if (waiting === undefined || waiting.window !== connection.id) return
              pending.delete(message.n)
              return yield* Deferred.succeed(waiting.answer, {
                _tag: "Opened",
                ok: message.ok,
                gone: message.gone,
              })
            }
            case "Mention": {
              const file = path.isAbsolute(message.file)
                ? yield* real(message.file)
                : path.resolve(window.folder, message.file)
              const folder = folderHolding(window.folders, file) ?? window.folder
              const text = mentionOf(folder, file, message.from, message.to, message.turn)
              if (text === null) return
              const held = sessionsIn(folder, yield* placesOf(yield* sessions.list))
              if (held.length === 0) return yield* say(window, SAY_NO_SESSION)
              return yield* deliver(window, {
                _tag: "Mention",
                id: randomUUID(),
                sessions: held,
                text,
              })
            }
            case "Back":
              return yield* deliver(window, {
                _tag: "Back",
                id: randomUUID(),
                folder: window.folder,
              })
            case "Show":
              return yield* deliver(window, {
                _tag: "Show",
                id: randomUUID(),
                session: message.session,
                seq: message.seq,
              })
            case "Problems": {
              const file = path.isAbsolute(message.file)
                ? yield* real(message.file)
                : path.resolve(window.folder, message.file)
              const held = sessionsIn(window.folder, yield* placesOf(yield* sessions.list))
              const touching = held.filter((id) => touched.get(id)?.has(file) === true)
              return yield* SubscriptionRef.update(problems, (all) =>
                reportProblems(all, connection.id, file, message.items, held, touching),
              )
            }
          }
        })

      const closed = (connection: CompanionConnection) =>
        Effect.andThen(
          Effect.andThen(
            FiberMap.remove(followers, connection.id),
            SubscriptionRef.update(problems, (all) => forgetWindow(all, connection.id)),
          ),
          SubscriptionRef.update(windows, (all) => {
            if (!all.has(connection.id)) return all
            const next = new Map(all)
            next.delete(connection.id)
            return next
          }),
        )

      yield* socket.serve({ message, closed })

      // A turn that starts empties its session's problems: what a window saw was of the last one.
      yield* Effect.gen(function* () {
        const statuses = new Map<string, string>()
        yield* sessions.changes.pipe(
          Stream.runForEach((all) =>
            Effect.gen(function* () {
              for (const session of all) {
                if (turnStarted(statuses.get(session.id), session.status)) {
                  yield* SubscriptionRef.update(problems, (now) => forgetSession(now, session.id))
                }
                statuses.set(session.id, session.status)
              }
            }),
          ),
        )
      }).pipe(Effect.forkIn(scope))

      /** The connected windows, mine or beside, that hold `folder`, the latest first. */
      const holding = (folder: string, beside: boolean) =>
        Effect.map(SubscriptionRef.get(windows), (all) =>
          [...all.values()]
            .filter(
              (window) =>
                window.beside === beside && folderHolding(window.folders, folder) !== null,
            )
            .toReversed(),
        )

      /** Sends `Open` to `window`; earlier ones to it are overtaken. Its answer, when awaited. */
      const sendOpen = (window: Window, at: OpenAt, focus: boolean) =>
        Effect.gen(function* () {
          const n = nextOrder()
          for (const [other, waiting] of pending) {
            if (waiting.window !== window.connection.id) continue
            pending.delete(other)
            yield* Deferred.succeed(waiting.answer, { _tag: "Superseded" })
          }
          const answer = yield* Deferred.make<Answer>()
          pending.set(n, { window: window.connection.id, answer })
          yield* window.connection.send({ _tag: "Open", n, at, focus })
          return Deferred.await(answer).pipe(
            Effect.timeoutOption(OPEN_ANSWER_WITHIN),
            Effect.ensuring(Effect.sync(() => pending.delete(n))),
          )
        })

      const windowsOf = (all: ReadonlyMap<number, Window>, places: ReadonlyArray<SessionPlace>) =>
        [...all.values()].map(
          (window): EditorWindow => ({
            id: window.window,
            beside: window.beside,
            folder: window.folder,
            sessions: sessionsIn(window.folder, places),
            file: window.file,
            unsaved: window.unsaved,
            current: window.companion === companionHash,
          }),
        )
      const companionHash = (yield* companion.package).hash

      return Companions.of({
        rendezvous: socket.rendezvous,
        windows: Stream.zipLatest(
          SubscriptionRef.changes(windows),
          sessions.changes.pipe(Stream.mapEffect(placesOf)),
        ).pipe(Stream.map(([all, places]) => windowsOf(all, places))),
        busy: SubscriptionRef.changes(windows).pipe(
          Stream.map((all) => [...all.values()].some((window) => window.beside && window.busy)),
          Stream.changes,
        ),
        open: Effect.fn("vscode.Companions.open")(function* (folder, at, focus, beside = false) {
          const resolved = yield* real(folder)
          const now = (yield* holding(resolved, beside))[0]
          if (now === undefined) {
            // `code` opens the window, or the page frames it: its extension may connect in a moment.
            yield* Effect.gen(function* () {
              const deadline = Date.now() + (beside ? CONNECT_BESIDE_WITHIN : CONNECT_WITHIN)
              while (Date.now() < deadline) {
                const window = (yield* holding(resolved, beside))[0]
                if (window !== undefined) {
                  yield* Effect.asVoid(sendOpen(window, at, focus))
                  return
                }
                yield* Effect.sleep(LOOK_EVERY)
              }
            }).pipe(Effect.forkIn(scope))
            return
          }
          const answer = yield* yield* sendOpen(now, at, focus)
          if (Option.isNone(answer)) {
            return yield* new Refused({ message: VsCodeMessages.text("refused.unanswered") })
          }
          if (answer.value._tag === "Opened" && !answer.value.ok) {
            return yield* new Refused({ message: VsCodeMessages.text("refused.notShown") })
          }
        }),
        asks: (client) =>
          Stream.callback<EditorAsk>((queue) =>
            Effect.acquireRelease(
              Effect.sync(() => {
                const state = clients.get(client) ?? {
                  queues: new Set(),
                  focusedAt: null,
                  openedAt: 0,
                }
                state.queues.add(queue)
                state.openedAt = nextOrder()
                clients.set(client, state)
              }),
              () =>
                Effect.sync(() => {
                  const state = clients.get(client)
                  if (state === undefined) return
                  state.queues.delete(queue)
                  if (state.queues.size === 0) clients.delete(client)
                }),
            ),
          ),
        problems: (session) =>
          Stream.unwrap(
            Effect.gen(function* () {
              const summary = (yield* sessions.list).find((one) => one.id === session)
              const cwd = summary === undefined ? null : yield* real(summary.cwd)
              return SubscriptionRef.changes(problems).pipe(
                Stream.map((all) => problemsFor(all, session, cwd)),
                Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
              )
            }),
          ),
        focused: Effect.fn("vscode.Companions.focused")(function* (client) {
          yield* Effect.sync(() => {
            const state = clients.get(client)
            if (state !== undefined) state.focusedAt = nextOrder()
            else clients.set(client, { queues: new Set(), focusedAt: nextOrder(), openedAt: 0 })
          })
        }),
      })
    }),
  )
}
