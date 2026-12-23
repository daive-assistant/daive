import {
  Journal,
  type JsonFile,
  Notifications,
  PluginContext,
  PluginFiles,
  Store,
} from "@daive/sdk/server"
import {
  Clock,
  Effect,
  FileSystem,
  Option,
  Path,
  Schedule,
  Schema,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { NotionMessages as M } from "../../messages.ts"
import {
  type Drift,
  DriftField,
  NotionId,
  NotionPlugin,
  PAGE,
  pageNameOf,
  pageRoute,
  WATCHED_AT_MOST,
} from "../../shared/index.ts"
import {
  driftOf,
  expectedAfter,
  type OwnWrite,
  type PageSnapshot,
  patchOf,
} from "../domain/drift.ts"
import { pageOf, pageRowOf } from "../domain/rows.ts"
import { type Follows, isDatabase } from "./follows.ts"
import type { Shown } from "./shown.ts"
import type { Work } from "./work.ts"

/**
 * « Changed since Claude read it »: what was given of each page to a session (`reads/<page>.json`
 * of the plugin's data), the pages watched for it, and what changed in them until I react. It asks
 * nothing of Notion: it is told by who reads (`sources.ts`), who gives a text to a session
 * (`tools.ts`, `kind.ts`) and who writes (`writer.ts`). A first change records one event
 * (`changedUnderWork`) and tells me once; the next ones only bring it up to date.
 *
 * A page has one start, whoever read it. When a session reads it while another one still holds an
 * older text, the start stays that older text: a change nobody told it is never forgotten.
 */

/**
 * The file of what was given of the page `id`. A sandbox's seed writes one once the plugin runs:
 * the folder is looked at again when what I follow, or whose it is, changes.
 */
export const readsFile = (id: string): string => `reads/${id}.json`

const Snapshot = {
  title: Schema.String,
  status: Schema.NullOr(Schema.String),
  statusOf: Schema.optionalKey(Schema.NullOr(Schema.String)),
  text: Schema.String,
}

export const GivenFile = Schema.Struct({
  version: Schema.Literal(1),
  page: Schema.String,
  /** What the sessions know of it: the start every change is told from. */
  ...Snapshot,
  /** When it was last given to one, epoch milliseconds: the latest are watched first. */
  at: Schema.Number,
  /** The sessions it was given to, latest first; those that know the change already, last. */
  sessions: Schema.Array(Schema.String),
  /**
   * Given through the field `text`, for a run whose session is not known yet: the sessions of the
   * runs on the page join as they open.
   */
  toRun: Schema.Boolean,
  /**
   * What changed, until I react. Without a field, the change was undone since: nothing is shown,
   * and I was told already.
   */
  drift: Schema.NullOr(
    Schema.Struct({
      fields: Schema.Array(DriftField),
      /** When Daive saw it last, epoch milliseconds. */
      at: Schema.Number,
      /** The page then: the start once I react. */
      now: Schema.Struct(Snapshot),
    }),
  ),
})
export type GivenFile = typeof GivenFile.Type

const NOT_GIVEN: GivenFile = {
  version: 1,
  page: "",
  title: "",
  status: null,
  text: "",
  at: 0,
  sessions: [],
  toRun: false,
  drift: null,
}

const readsAsGiven = Schema.decodeUnknownEffect(Schema.fromJsonString(GivenFile))

const SPEC = { schema: GivenFile, version: 1, empty: NOT_GIVEN, mode: 0o600 } as const

/**
 * How long a text given to a run that is not there yet is kept: a launch dialog reads it before I
 * launch, and nothing is watched nor told until I do.
 */
const RUN_WITHIN_MS = 60 * 60_000

/** How often what waits for its run is looked at. */
const LOOK_EVERY = "1 minute"

/** What is held of a page: its file, and the lines that changed, worked out once. */
interface Given {
  readonly file: JsonFile<GivenFile>
  readonly value: GivenFile
  readonly patch: string
}

const snapshotOf = ({ title, status, statusOf, text }: PageSnapshot): PageSnapshot => ({
  title,
  status,
  ...(statusOf === undefined ? {} : { statusOf }),
  text,
})

/** `value` from the start `start`, its change told from there. */
const startingFrom = (value: GivenFile, start: PageSnapshot): GivenFile => ({
  ...value,
  ...snapshotOf(start),
  drift: value.drift === null ? null : { ...value.drift, fields: driftOf(start, value.drift.now) },
})

/**
 * `value` with its status read from the same property as in `now`. When what I follow makes it
 * another one, two values of two properties say nothing of a change: the status of now is the
 * start, in silence.
 */
const readAs = (value: GivenFile, now: PageSnapshot): GivenFile => {
  const { statusOf } = now
  if (value.statusOf === undefined || statusOf === undefined || value.statusOf === statusOf) {
    return value
  }
  const same = <A extends PageSnapshot>(one: A): A => ({ ...one, status: now.status, statusOf })
  const drift = value.drift === null ? null : { ...value.drift, now: same(value.drift.now) }
  return startingFrom({ ...value, drift }, same(snapshotOf(value)))
}

export interface Drifts {
  /**
   * The page `id` was given to a session as `snapshot`: watched from now on, its start that text.
   * `session` `null`: through the field `text`, for the run that is starting. Nothing is kept of a
   * page that is not shown: one read with a card is not watched.
   */
  readonly given: (input: {
    readonly page: string
    readonly snapshot: PageSnapshot
    readonly session: string | null
  }) => Effect.Effect<void>
  /** The pages to read every minute: those last given to a session under way, `WATCHED_AT_MOST` at most. */
  readonly watched: () => ReadonlySet<string>
  /** Given to a session under way, but past the most: the page says that a change is not told. */
  readonly unwatched: (id: string) => boolean
  /** The page `id` was read again from Notion, and is `snapshot` now. */
  readonly seen: (id: string, snapshot: PageSnapshot) => Effect.Effect<void>
  /** Daive wrote it: the start becomes what the page should be after that. */
  readonly wrote: (id: string, write: OwnWrite) => Effect.Effect<void>
  /** I reacted: the start becomes the page as it was last seen. */
  readonly dismiss: (id: string) => Effect.Effect<void>
  /** What changed in it since a session read it; `null`: nothing, or I reacted. */
  readonly of: (id: string) => Drift | null
  /** The pages that changed, latest first. */
  readonly drifted: () => ReadonlyArray<string>
  /** At once, then after each change of the pages watched or of what changed in them. */
  readonly changes: Stream.Stream<void>
}

export const makeDrifts = (input: {
  readonly follows: Follows
  readonly shown: Shown
  readonly work: Work
}): Effect.Effect<
  Drifts,
  never,
  | PluginFiles
  | PluginContext
  | FileSystem.FileSystem
  | Path.Path
  | Store
  | Journal
  | Notifications
  | Scope.Scope
> =>
  Effect.gen(function* () {
    const { follows, shown, work } = input
    const files = yield* PluginFiles
    const { dataDirectory } = yield* PluginContext
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const folder = path.join(dataDirectory, "reads")
    const store = yield* Store
    const journal = yield* Journal
    const notifications = yield* Notifications
    const isId = Schema.is(NotionId)

    const held = new Map<string, Given>()
    const version = yield* SubscriptionRef.make(0)
    // One change at a time: what is read, given and written of a page come from different fibers.
    const lock = yield* Semaphore.make(1)
    const inTurn = <A>(change: Effect.Effect<A>) =>
      lock.withPermit(change).pipe(Effect.uninterruptible)

    // ——— Who still holds what was given ———

    const sessionsOf = ({ sessions }: GivenFile) => sessions.filter(work.underWay)
    /** Given to a run that is under way, whose session is not there yet. */
    const isInRun = (value: GivenFile) =>
      value.toRun && sessionsOf(value).length === 0 && work.working().has(value.page)
    /** Claude knows it, or is about to: what changes in it is worth telling. */
    const isRead = (value: GivenFile) => sessionsOf(value).length > 0 || isInRun(value)

    /** The pages Claude has read, those read last first. */
    const readNow = (): ReadonlyArray<string> =>
      [...held.values()]
        .filter(({ value }) => isRead(value))
        .toSorted((a, b) => b.value.at - a.value.at)
        .map(({ value }) => value.page)

    const of = (id: string): Drift | null => {
      const given = held.get(id)
      if (given === undefined || !isRead(given.value)) return null
      const { value, patch } = given
      if (value.drift === null || value.drift.fields.length === 0) return null
      const { fields, at } = value.drift
      return { fields, at, sessions: sessionsOf(value), patch }
    }
    const drifted = (): ReadonlyArray<string> =>
      [...held.keys()]
        .flatMap((id) => {
          const drift = of(id)
          return drift === null ? [] : [{ id, at: drift.at }]
        })
        .toSorted((a, b) => b.at - a.at)
        .map(({ id }) => id)

    /** What was last told by `changes`. */
    let told = ""
    const tell = Effect.suspend(() => {
      const now = JSON.stringify([readNow(), drifted().map((id) => [id, of(id)])])
      if (now === told) return Effect.void
      told = now
      return SubscriptionRef.update(version, (n) => n + 1)
    })

    // ——— The files ———

    const hold = (file: JsonFile<GivenFile>, value: GivenFile) =>
      held.set(value.page, {
        file,
        value,
        patch: value.drift === null ? "" : patchOf(value.text, value.drift.now.text),
      })
    const put = (file: JsonFile<GivenFile>, value: GivenFile) =>
      Effect.suspend(() => {
        hold(file, value)
        return file.write(value)
      })

    /** The file of a page; `null` for one a later Daive wrote, which is left as it is. */
    const fileOf = (id: string) =>
      files
        .file(readsFile(id), SPEC)
        .pipe(
          Effect.catch((tooNew) =>
            Effect.as(
              Effect.logWarning("notion: a newer Daive wrote what a session read", tooNew.path),
              null,
            ),
          ),
        )

    /** Takes the files that are not held yet. One half written is left for the next look. */
    const lookAgain = Effect.gen(function* () {
      const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => []))
      for (const name of names) {
        const id = name.endsWith(".json") ? name.slice(0, -".json".length) : ""
        if (!isId(id) || held.has(id)) continue
        const read = yield* fs
          .readFileString(path.join(folder, name))
          .pipe(Effect.flatMap(readsAsGiven), Effect.option)
        if (Option.isNone(read) || read.value.page !== id) continue
        const file = yield* fileOf(id)
        if (file !== null) hold(file, read.value)
      }
    })

    /** The sessions the runs on the page opened since it was given join; what nobody holds goes. */
    const settle = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      for (const { file, value } of [...held.values()]) {
        const joining = !value.toRun
          ? []
          : work
              .of(value.page)
              .sessions.filter(
                ({ id, createdAt }) =>
                  createdAt >= value.at && work.underWay(id) && !value.sessions.includes(id),
              )
              .map(({ id }) => id)
        const next: GivenFile = {
          ...value,
          // One that joins once something changed was given what is there now.
          sessions:
            value.drift === null
              ? [...joining, ...value.sessions]
              : [...value.sessions, ...joining],
          toRun: value.toRun && (work.working().has(value.page) || now - value.at < RUN_WITHIN_MS),
        }
        if (!next.toRun && sessionsOf(next).length === 0) {
          held.delete(value.page)
          yield* files.remove(readsFile(value.page))
        } else if (joining.length > 0 || next.toRun !== value.toRun) yield* put(file, next)
      }
    })

    // ——— What the others tell ———

    const given = Effect.fn("notion.Drifts.given")(function* ({
      page,
      snapshot,
      session,
    }: Parameters<Drifts["given"]>[0]) {
      if (!shown.has(page)) return
      yield* inTurn(
        Effect.gen(function* () {
          yield* settle
          const at = yield* Clock.currentTimeMillis
          const before = held.get(page)
          const file = before?.file ?? (yield* fileOf(page))
          if (file === null) return
          const was = readAs(before?.value ?? NOT_GIVEN, snapshot)
          const others = sessionsOf(was).filter((id) => id !== session)
          // A run that was given it has no session to say it by yet; a text given to a run again
          // is most often the same one's, launched from a dialog opened twice.
          const isHeld = others.length > 0 || (session !== null && isInRun(was))
          const isOlder = isHeld && driftOf(was, snapshot).length > 0
          const mine = session === null ? [] : [session]
          yield* put(file, {
            version: 1,
            page,
            ...snapshotOf(isOlder ? was : snapshot),
            at,
            sessions: isOlder ? [...others, ...mine] : [...mine, ...others],
            toRun: was.toRun || session === null,
            drift: isOlder ? was.drift : null,
          })
          yield* tell
        }),
      )
    })

    /** What a sentence calls the page: its key, or what stands for one. */
    const nameOf = (id: string) =>
      Effect.map(store.get(PAGE, id), (found) => {
        const row = Option.isSome(found) ? pageRowOf(found.value) : null
        if (row === null) return pageNameOf({ id, key: null })
        const on = follows.all().filter(isDatabase)
        return pageNameOf(pageOf(row, on.find(({ what }) => what.source === row.source)?.what.use))
      })

    /** One event and one notice: which page and what moved, never its words. */
    const announce = (id: string, fields: ReadonlyArray<DriftField>, at: number) =>
      Effect.gen(function* () {
        const about = NotionPlugin.events.page.changedUnderWork
        const isNew = yield* journal.append(about, {
          id,
          data: { fields },
          key: `${id}:drift:${at}`,
        })
        if (!isNew) return
        yield* notifications
          .notify(about, {
            title: M.text("notice.changedUnderWork.title", { key: yield* nameOf(id) }),
            href: pageRoute(id),
            key: `${id}:changedUnderWork`,
            id,
          })
          .pipe(
            Effect.catch((refused) =>
              Effect.logWarning("notion: a notification was refused", refused.message),
            ),
          )
      })

    const seen = Effect.fn("notion.Drifts.seen")(function* (id: string, snapshot: PageSnapshot) {
      if (!held.has(id)) return
      yield* inTurn(
        Effect.gen(function* () {
          const before = held.get(id)
          if (before === undefined) return
          const { file } = before
          const value = readAs(before.value, snapshot)
          if (!isRead(value)) return
          const fields = driftOf(value, snapshot)
          if (
            value.drift === null
              ? fields.length === 0
              : driftOf(value.drift.now, snapshot).length === 0
          ) {
            if (value === before.value) return
            yield* put(file, value)
            return yield* tell
          }
          const at = yield* Clock.currentTimeMillis
          yield* put(file, { ...value, drift: { fields, at, now: snapshotOf(snapshot) } })
          yield* tell
          if (value.drift === null) yield* announce(id, fields, at)
        }),
      )
    })

    const wrote = Effect.fn("notion.Drifts.wrote")(function* (id: string, write: OwnWrite) {
      yield* inTurn(
        Effect.gen(function* () {
          const before = held.get(id)
          if (before === undefined) return
          const { file, value } = before
          // What was seen last has it too, or my Dismiss before the next read would forget it.
          const drift =
            value.drift === null
              ? null
              : { ...value.drift, now: expectedAfter(value.drift.now, write) }
          yield* put(file, startingFrom({ ...value, drift }, expectedAfter(value, write)))
          yield* tell
        }),
      )
    })

    const dismiss = Effect.fn("notion.Drifts.dismiss")(function* (id: string) {
      yield* inTurn(
        Effect.gen(function* () {
          const before = held.get(id)
          if (before === undefined || before.value.drift === null) return
          const { now } = before.value.drift
          yield* put(before.file, { ...before.value, ...snapshotOf(now), drift: null })
          yield* tell
        }),
      )
    })

    // ——— What it follows ———

    const look = inTurn(Effect.andThen(lookAgain, Effect.andThen(settle, tell)))
    yield* look
    yield* follows.changes.pipe(
      Stream.runForEach(() => look),
      Effect.forkScoped,
    )
    yield* work.changes.pipe(
      Stream.runForEach(() => inTurn(Effect.andThen(settle, tell))),
      Effect.forkScoped,
    )
    yield* look.pipe(Effect.repeat(Schedule.spaced(LOOK_EVERY)), Effect.forkScoped)

    return {
      given,
      watched: () => new Set(readNow().slice(0, WATCHED_AT_MOST)),
      unwatched: (id) => readNow().indexOf(id) >= WATCHED_AT_MOST,
      seen,
      wrote,
      dismiss,
      of,
      drifted,
      changes: Stream.map(SubscriptionRef.changes(version), () => undefined),
    } satisfies Drifts
  })
