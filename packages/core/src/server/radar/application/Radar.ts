import {
  type ClashBlockText,
  type Collision,
  DEFAULT_RADAR_IGNORE,
  isRealClash,
  isUnderWay,
  type RadarFolder,
  RadarMessages,
  type RadarState,
  type RadarStatus,
  Refused,
  type Session,
  type SessionEvent,
  type TellResult,
  type Text,
  type Told,
  type Workspace,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, Queue, Semaphore, Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import { HeldSessions } from "../../sessions/index.ts"
import { Workspaces } from "../../workspaces/index.ts"
import { CADENCE, checked, dueAt, type FolderClock, hinted, NEW_CLOCK } from "../domain/cadence.ts"
import { ignoreOf } from "../domain/ignore.ts"
import {
  CLEAN,
  type Finding,
  isKnown,
  isShown,
  keptOf,
  nextPairState,
  type PairState,
} from "../domain/pairState.ts"
import { RADAR_FILE_NAME, RADAR_FILE_SPEC, type RadarFile } from "../domain/radarFile.ts"
import { type TellSide, tellMessages } from "../domain/tell.ts"
import {
  isActive,
  isCompared,
  type Watched,
  type WatchedSession,
  watchedOf,
} from "../domain/watched.ts"
import {
  collisionIdOf,
  DryMerges,
  type RadarGitFailed,
  type RadarSnapshot,
  type Reading,
} from "./DryMerges.ts"

/** The tools whose result hints that a folder changed. */
const HINT_TOOLS: ReadonlySet<string> = new Set([
  "Edit",
  "MultiEdit",
  "Write",
  "NotebookEdit",
  "Bash",
])
/** The calls not yet answered whose tool is kept, to know it in their answer. */
const CALLS_HELD = 2_000
/** Beyond it, a workspace's store is emptied between two checks. */
const STORE_BYTES = 200 * 1024 * 1024
/** How often a workspace's store is measured. */
const STORE_MEASURED_EVERY = 5 * 60_000

/** A folder the radar watches, and what it read of it. */
interface FolderRecord {
  readonly workspace: string
  readonly folder: string
  awake: boolean
  sessions: ReadonlyArray<string>
  clock: FolderClock
  snapshot: RadarSnapshot | null
  state: RadarFolder["state"]
  /** Time limits passed in a row: two make it slow. */
  timeouts: number
}

/** A pair of folders of one workspace, `a` < `b`. */
interface PairRecord {
  readonly id: string
  readonly workspace: string
  readonly a: string
  readonly b: string
  state: PairState
  /** What its last reading was made of (trees and heads), and what it found. */
  key: string | null
  reading: Reading | null
  /** The last reading that found a clash: what a collision shows. */
  clash: Extract<Reading, { readonly _tag: "Clash" }> | null
  checkedAt: number
}

const folderKey = (workspace: string, folder: string) => `${workspace}\0${folder}`

/** Whether a session is awake: a turn under way, a process open, a request waiting. */
const isAwake = (session: Session) =>
  isUnderWay(session.status) || session.live || session.pending.length > 0

/**
 * The collision radar: two of my sessions that change the same lines in two checkouts of one
 * repository, found within the minute as the merge of their branches would stop on them.
 *
 * One fiber reads the sessions I hold (their folders, whether they are awake) and the hints of
 * their tools (an edit, a command), and reads the folders again at their cadence (`cadence.ts`):
 * a snapshot in Daive's own store, then a dry merge with each other folder of the workspace
 * (`DryMerges`). Nothing runs for a workspace with fewer than two folders, or none awake and no
 * pair known. A collision shows after two readings that find it and goes after two that do not
 * (`pairState.ts`); `radar.json` keeps when each started across a restart.
 */
export class Radar extends Context.Service<
  Radar,
  {
    /** What the radar sees, at once and on every change. */
    readonly changes: Stream.Stream<RadarState>
    /** The blocks' texts of the collision `id`, as the last check read them: no git runs. */
    readonly blocks: (
      id: string,
    ) => Effect.Effect<
      { readonly seen: string; readonly blocks: ReadonlyArray<ClashBlockText> },
      Refused
    >
    /**
     * Tells the lead session of each side of the collision `id` who keeps the lines: the other
     * side first, then `keeps`. Refused when `seen` is no longer the collision's; a session that
     * cannot be told goes in `failed` and stops nothing. `told` is kept once the side that gives
     * way was told.
     */
    readonly tell: (
      id: string,
      keeps: "a" | "b",
      seen: string,
    ) => Effect.Effect<TellResult, Refused>
  }
>()("@daive/core/server/radar/Radar") {
  static readonly layer = Layer.effect(
    Radar,
    Effect.gen(function* () {
      const held = yield* HeldSessions
      const workspaces = yield* Workspaces
      const git = yield* DryMerges
      const file = yield* (yield* Home).file(RADAR_FILE_NAME, RADAR_FILE_SPEC)
      const published = yield* SubscriptionRef.make<RadarState | null>(null)
      const wake = yield* Queue.sliding<void>(1)
      // One change of the state at a time: a check, or the folders read again.
      const lock = yield* Semaphore.make(1)

      let status: RadarStatus | null = null
      let watched: Watched = { folders: new Map(), leftOut: [] }
      let sessionsNow: ReadonlyArray<Session> | null = null
      let workspacesNow: ReadonlyArray<Workspace> | null = null
      const folders = new Map<string, FolderRecord>()
      const pairs = new Map<string, PairRecord>()
      /** The collisions `radar.json` kept, until their pair is seen again or gone. */
      const restored = new Map<string, { readonly since: number; readonly told: Told | null }>(
        (yield* file.read).collisions.map((kept) => [
          kept.id,
          { since: kept.since, told: kept.told },
        ]),
      )
      /** The workspaces whose store holds snapshots, and when each was last measured. */
      const stores = new Map<string, number>()
      const tools = new Map<string, string>()
      /** What each workspace ignored when it was last read, to read it again when it changes. */
      const ignores = new Map<string, string>()

      // The store is emptied at start: its trees are of another run.
      yield* git.forget(null)

      /** The patterns a workspace adds to the defaults, as its policy says now. */
      const patternsOf = (workspace: string): ReadonlyArray<string> =>
        workspacesNow?.find((one) => one.id === workspace)?.radar.ignore ?? []

      /** The paths a workspace ignores: the defaults, then its own, the last to match deciding. */
      const ignoreFor = (workspace: string) =>
        ignoreOf([...DEFAULT_RADAR_IGNORE, ...patternsOf(workspace)])

      const foldersOf = (workspace: string): ReadonlyArray<FolderRecord> =>
        (watched.folders.get(workspace) ?? []).flatMap((one) => {
          const record = folders.get(folderKey(workspace, one.folder))
          return record === undefined ? [] : [record]
        })

      const pairOf = (workspace: string, x: string, y: string) => {
        const [a, b] = x < y ? [x, y] : [y, x]
        return pairs.get(collisionIdOf(workspace, a, b))
      }

      const anyKnown = (workspace: string) =>
        [...pairs.values()].some((pair) => pair.workspace === workspace && isKnown(pair.state))

      const sideOf = (record: FolderRecord) => ({
        folder: record.folder,
        branch: record.snapshot?.branch ?? null,
        sessions: record.sessions,
      })

      const stateNow = (): RadarState => {
        const shown: Array<Collision> = []
        for (const pair of pairs.values()) {
          if (!isShown(pair.state) || pair.clash === null) continue
          if (pair.state._tag !== "Open" && pair.state._tag !== "Clearing") continue
          const a = folders.get(folderKey(pair.workspace, pair.a))
          const b = folders.get(folderKey(pair.workspace, pair.b))
          if (a === undefined || b === undefined) continue
          shown.push({
            id: pair.id,
            workspace: pair.workspace,
            a: sideOf(a),
            b: sideOf(b),
            base: pair.clash.base,
            files: pair.clash.files,
            moreFiles: pair.clash.moreFiles,
            since: pair.state.since,
            checkedAt: pair.checkedAt,
            seen: pair.clash.seen,
            told: pair.state.told,
          })
        }
        return {
          status: status ?? { _tag: "On" },
          folders: [...watched.folders.keys()].flatMap((workspace) =>
            foldersOf(workspace).map((record) => ({
              workspace,
              folder: record.folder,
              branch: record.snapshot?.branch ?? null,
              state: record.state,
              skipped: record.snapshot?.skipped ?? 0,
            })),
          ),
          leftOut: watched.leftOut,
          collisions: shown.toSorted((x, y) => x.since - y.since || x.id.localeCompare(y.id)),
        }
      }

      const publish = Effect.gen(function* () {
        const next = stateNow()
        const before = yield* SubscriptionRef.get(published)
        if (before !== null && JSON.stringify(before) === JSON.stringify(next)) return
        yield* SubscriptionRef.set(published, next)
      })

      /** `radar.json` as the pairs and the collisions still restored say, written when it moved. */
      const persist = Effect.gen(function* () {
        const kept = new Map(restored)
        for (const pair of pairs.values()) {
          const one = keptOf(pair.state)
          if (one !== null) kept.set(pair.id, one)
        }
        const next: RadarFile = {
          version: 1,
          collisions: [...kept]
            .map(([id, one]) => ({ id, since: one.since, told: one.told }))
            .toSorted((x, y) => x.id.localeCompare(y.id)),
        }
        const before = yield* file.read
        if (JSON.stringify(before) !== JSON.stringify(next)) yield* file.write(next)
      })

      /** Empties the store of `workspace`, and what read it. */
      const forgetStore = (workspace: string) =>
        Effect.gen(function* () {
          yield* git.forget(workspace)
          stores.delete(workspace)
          for (const record of folders.values()) {
            if (record.workspace === workspace) record.snapshot = null
          }
          for (const pair of pairs.values()) {
            if (pair.workspace === workspace) {
              pair.key = null
              pair.reading = null
            }
          }
        })

      /** The folders read again from the sessions and the workspaces of now. */
      const refresh = lock.withPermits(1)(
        Effect.gen(function* () {
          if (sessionsNow === null || workspacesNow === null) return
          const watchedWorkspaces = new Set(
            workspacesNow
              .filter(
                (workspace) =>
                  workspace.kind === "git" && workspace.available && workspace.radar.watch,
              )
              .map((workspace) => workspace.id),
          )
          const list: Array<WatchedSession> = []
          for (const session of sessionsNow) {
            if (session.workspace === null || !watchedWorkspaces.has(session.workspace)) continue
            const top = yield* git.top(session.worktree?.path ?? session.cwd)
            if (top === null) continue
            list.push({
              id: session.id,
              workspace: session.workspace,
              folder: top,
              awake: isAwake(session),
              updatedAt: session.updatedAt,
            })
          }
          watched = watchedOf(list, watchedWorkspaces)
          const present = new Set<string>()
          for (const [workspace, list] of watched.folders) {
            for (const one of list) {
              const key = folderKey(workspace, one.folder)
              present.add(key)
              const known = folders.get(key)
              if (known === undefined) {
                folders.set(key, {
                  workspace,
                  folder: one.folder,
                  awake: one.awake,
                  sessions: one.sessions,
                  clock: NEW_CLOCK,
                  snapshot: null,
                  state: "watching",
                  timeouts: 0,
                })
              } else {
                known.awake = one.awake
                known.sessions = one.sessions
              }
            }
            // Every pair of the workspace, known or new; one `radar.json` kept starts restored.
            for (const x of list) {
              for (const y of list) {
                if (x.folder >= y.folder) continue
                const id = collisionIdOf(workspace, x.folder, y.folder)
                if (pairs.has(id)) continue
                const kept = restored.get(id)
                restored.delete(id)
                pairs.set(id, {
                  id,
                  workspace,
                  a: x.folder,
                  b: y.folder,
                  state: kept === undefined ? CLEAN : { _tag: "Restored", ...kept },
                  key: null,
                  reading: null,
                  clash: null,
                  checkedAt: 0,
                })
              }
            }
          }
          // A workspace whose ignored paths changed: its folders are read again at once, so that
          // what is ignored closes its collisions, and what is no longer reopens them.
          const now = yield* Clock.currentTimeMillis
          for (const workspace of watchedWorkspaces) {
            const signature = JSON.stringify(patternsOf(workspace))
            const before = ignores.get(workspace)
            ignores.set(workspace, signature)
            if (before === undefined || before === signature) continue
            for (const record of foldersOf(workspace)) {
              record.clock = { ...record.clock, confirmAt: now }
            }
          }
          for (const workspace of [...ignores.keys()]) {
            if (!watchedWorkspaces.has(workspace)) ignores.delete(workspace)
          }
          // A folder no longer held: gone, and its pairs with it.
          for (const key of [...folders.keys()]) if (!present.has(key)) folders.delete(key)
          for (const [id, pair] of pairs) {
            if (
              !present.has(folderKey(pair.workspace, pair.a)) ||
              !present.has(folderKey(pair.workspace, pair.b))
            ) {
              pairs.delete(id)
            }
          }
          // What `radar.json` kept and no pair of now matches is gone.
          restored.clear()
          // A workspace without two folders keeps no snapshot.
          for (const workspace of [...stores.keys()]) {
            if ((watched.folders.get(workspace)?.length ?? 0) < 2) yield* forgetStore(workspace)
          }
          yield* persist
          yield* publish
        }),
      )

      /** Whether the failure was a time limit; the folder's state follows. */
      const failedIn = (record: FolderRecord, error: RadarGitFailed) => {
        if (error.slow) {
          record.timeouts++
          if (record.timeouts >= 2) record.state = "slow"
        } else {
          record.timeouts = 0
          record.state = "unreadable"
        }
      }

      /** The snapshot of `record` now; `null` when git could not take it. */
      const snapshotOf = (record: FolderRecord) =>
        git.snapshot(record.workspace, record.folder).pipe(
          Effect.map((snapshot): RadarSnapshot | null => {
            record.snapshot = snapshot
            record.timeouts = 0
            record.state = "watching"
            if (!stores.has(record.workspace)) stores.set(record.workspace, 0)
            return snapshot
          }),
          Effect.catchTag("RadarGitFailed", (error) =>
            Effect.sync(() => {
              failedIn(record, error)
              return null
            }),
          ),
        )

      /** Reads `record` again and compares it with each other folder of its workspace. */
      const check = (record: FolderRecord) =>
        Effect.gen(function* () {
          const started = yield* Clock.currentTimeMillis
          const hintsBefore = record.clock.lastHint
          if (status === null) status = yield* git.probe(record.workspace, record.folder)
          let confirm = false
          if (status._tag === "On") {
            const mine = yield* snapshotOf(record)
            for (const other of mine === null ? [] : foldersOf(record.workspace)) {
              if (other === record) continue
              const pair = pairOf(record.workspace, record.folder, other.folder)
              if (pair === undefined) continue
              if (!isCompared(record, other, isKnown(pair.state))) continue
              const theirs = other.snapshot ?? (yield* snapshotOf(other))
              if (mine === null || theirs === null) continue
              const [a, b] = record.folder === pair.a ? [mine, theirs] : [theirs, mine]
              const key = `${a.tree}:${b.tree}:${a.head}:${b.head}:${JSON.stringify(
                patternsOf(record.workspace),
              )}`
              // The same trees and heads as before: no merge again, its finding counts again.
              const reading =
                pair.key === key && pair.reading !== null
                  ? pair.reading
                  : yield* git.compare(record.workspace, a, b, ignoreFor(record.workspace)).pipe(
                      Effect.catchTag("RadarGitFailed", (error) =>
                        Effect.sync(() => {
                          failedIn(record, error)
                          return null
                        }),
                      ),
                    )
              if (reading === null) continue
              pair.key = key
              pair.reading = reading
              if (reading._tag === "Skip") continue
              const finding: Finding =
                reading._tag === "Clash" &&
                (reading.files.some(isRealClash) || reading.moreFiles > 0)
                  ? "clash"
                  : "clean"
              // A reading is dated when its check began: the confirmation, 5 s later, is.
              const next = nextPairState(pair.state, finding, started, CADENCE.confirm)
              // A first finding, or a first clean one, is read again 5 s later.
              if (
                next.state._tag === "Suspect" ||
                (next.state._tag === "Clearing" && pair.state._tag !== "Clearing")
              ) {
                confirm = true
              }
              pair.state = next.state
              pair.checkedAt = yield* Clock.currentTimeMillis
              if (reading._tag === "Clash" && finding === "clash") pair.clash = reading
              if (pair.state._tag === "Clean") pair.clash = null
            }
          }
          // A hint that came while it was read asks for another reading.
          const late = record.clock.lastHint !== hintsBefore ? record.clock : null
          record.clock = checked(started, confirm)
          if (late !== null && late.lastHint !== null) {
            record.clock = { ...record.clock, firstHint: late.firstHint, lastHint: late.lastHint }
          }
          yield* persist
          yield* publish
        }).pipe(Effect.withSpan("radar.Radar.check"))

      /** Measures the store of each workspace now and then; beyond 200 MB, it is emptied. */
      const tidyStores = (now: number) =>
        Effect.gen(function* () {
          for (const [workspace, measured] of [...stores]) {
            if (now - measured < STORE_MEASURED_EVERY) continue
            stores.set(workspace, now)
            if ((yield* git.storeBytes(workspace)) > STORE_BYTES) yield* forgetStore(workspace)
          }
        })

      /** The folder due first among the workspaces that run git, and when. */
      const nextDue = () => {
        let first: { record: FolderRecord; at: number } | null = null
        for (const [workspace, list] of watched.folders) {
          if (!isActive(list, anyKnown(workspace))) continue
          for (const record of foldersOf(workspace)) {
            const at = dueAt(record.clock, record.awake, record.state === "slow", CADENCE)
            if (first === null || at < first.at) first = { record, at }
          }
        }
        return first
      }

      const loop = Effect.gen(function* () {
        while (true) {
          const now = yield* Clock.currentTimeMillis
          const due = nextDue()
          if (due !== null && due.at <= now) {
            yield* lock.withPermits(1)(
              Effect.gen(function* () {
                yield* tidyStores(now)
                // Read again under the lock: the folders may have moved meanwhile.
                const still = nextDue()
                if (still !== null && still.at <= now) yield* check(still.record)
              }),
            )
            continue
          }
          const wait =
            due === null ? Effect.never : Effect.sleep(Math.max(1, Math.min(due.at - now, 60_000)))
          yield* Effect.race(Queue.take(wake), wait)
        }
      })

      const poke = Queue.offer(wake, undefined).pipe(Effect.asVoid)

      /** A tool's result in a session: its folder changed, maybe. */
      const onEntry = (session: string, event: SessionEvent) =>
        Effect.gen(function* () {
          if (event._tag === "ToolUse") {
            tools.set(event.id, event.tool)
            if (tools.size > CALLS_HELD) tools.delete(tools.keys().next().value ?? "")
            return
          }
          if (event._tag !== "ToolResult") return
          const tool = tools.get(event.id)
          tools.delete(event.id)
          if (tool === undefined || !HINT_TOOLS.has(tool)) return
          const now = yield* Clock.currentTimeMillis
          for (const record of folders.values()) {
            if (record.sessions.includes(session)) record.clock = hinted(record.clock, now)
          }
          yield* poke
        })

      yield* Effect.forkScoped(
        Stream.runForEach(held.changes, (list) =>
          Effect.gen(function* () {
            sessionsNow = list
            yield* refresh
            yield* poke
          }),
        ),
      )
      yield* Effect.forkScoped(
        Stream.runForEach(workspaces.changes, (list) =>
          Effect.gen(function* () {
            workspacesNow = list
            yield* refresh
            yield* poke
          }),
        ),
      )
      yield* Effect.forkScoped(
        Stream.runForEach(held.events, ({ sessionId, entry }) =>
          entry.rebuilt === true ? Effect.void : onEntry(sessionId, entry.event),
        ),
      )
      yield* Effect.forkScoped(loop)
      yield* publish

      /** The pair of the collision `id` as shown now; refused when it no longer is. */
      const shownPair = (id: string) =>
        Effect.gen(function* () {
          const pair = pairs.get(id)
          if (pair === undefined || !isShown(pair.state) || pair.clash === null) {
            return yield* new Refused({ message: RadarMessages.text("gone") })
          }
          return { pair, clash: pair.clash }
        })

      const blocks = Effect.fn("radar.Radar.blocks")(function* (id: string) {
        const { clash } = yield* shownPair(id)
        return { seen: clash.seen, blocks: clash.texts }
      })

      /** The session `id` as held now; `null` when it is no longer. */
      const sessionNow = (id: string | undefined) =>
        id === undefined ? null : (sessionsNow?.find((session) => session.id === id) ?? null)

      const tell = Effect.fn("radar.Radar.tell")(function* (
        id: string,
        keeps: "a" | "b",
        seen: string,
      ) {
        const { pair, clash } = yield* lock.withPermits(1)(shownPair(id))
        if (clash.seen !== seen) {
          return yield* new Refused({ message: RadarMessages.text("changed") })
        }
        const gives: "a" | "b" = keeps === "a" ? "b" : "a"
        const recordOf = (side: "a" | "b") =>
          folders.get(folderKey(pair.workspace, side === "a" ? pair.a : pair.b))
        const leadOf = (side: "a" | "b") => recordOf(side)?.sessions[0]
        const sideOf = (side: "a" | "b"): TellSide => {
          const record = recordOf(side)
          const session = sessionNow(leadOf(side))
          const folder = side === "a" ? pair.a : pair.b
          return {
            title: session?.title ?? folder.slice(folder.lastIndexOf("/") + 1),
            branch: record?.snapshot?.branch ?? null,
            // A side is a folder: any of its sessions may have written the lines.
            readOutside:
              record?.sessions.some((one) => sessionNow(one)?.readOutside === true) ?? false,
          }
        }
        const messages = tellMessages({
          keeps,
          a: sideOf("a"),
          b: sideOf("b"),
          files: clash.files,
          moreFiles: clash.moreFiles,
          texts: clash.texts,
        })
        const told: Array<string> = []
        const failed: Array<{ session: string; reason: Text }> = []
        const sendTo = (side: "a" | "b", text: string) =>
          Effect.gen(function* () {
            const lead = leadOf(side)
            if (lead === undefined || sessionNow(lead) === null) {
              failed.push({
                session: lead ?? "",
                reason: RadarMessages.text("noSession"),
              })
              return false
            }
            const refused = yield* held.send(lead, text).pipe(
              Effect.as(null),
              Effect.catchTag("Refused", (error) => Effect.succeed(error.message)),
            )
            if (refused !== null) {
              failed.push({ session: lead, reason: refused })
              return false
            }
            told.push(lead)
            return true
          })
        // The side that gives way first: once it was told, so is the collision.
        if (yield* sendTo(gives, messages.yields)) {
          const at = yield* Clock.currentTimeMillis
          yield* lock.withPermits(1)(
            Effect.gen(function* () {
              const now = pairs.get(id)
              if (now === undefined) return
              if (now.state._tag !== "Open" && now.state._tag !== "Clearing") return
              now.state = { ...now.state, told: { at, keeps } }
              yield* persist
              yield* publish
            }),
          )
        }
        yield* sendTo(keeps, messages.keeps)
        return { told, failed } satisfies TellResult
      })

      return Radar.of({
        blocks,
        tell,
        changes: SubscriptionRef.changes(published).pipe(
          Stream.filter((state): state is RadarState => state !== null),
        ),
      })
    }),
  )
}
