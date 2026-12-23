import { type FileTooNew, PluginFiles, Runs, Store } from "@daive/sdk/server"
import { Clock, Effect, Schema, type Scope, Semaphore, Stream, SubscriptionRef } from "effect"
import { FOLLOWED, type Follow, PAGE, parsePage, type ShownWhy } from "../../shared/index.ts"
import { pageOf, pageRowOf } from "../domain/rows.ts"
import {
  launchedOf,
  nextEndOf,
  type OpenedEntry,
  openedWith,
  shownOf,
  stillOpened,
} from "../domain/shown.ts"
import { type Follows, isDatabase } from "./follows.ts"
import type { Work } from "./work.ts"

/**
 * « Shown to Claude », kept in memory once (`domain/shown.ts` decides): the tools, the kind, the
 * writer and the drift all read it here, at once, so that a card's `when` can. Built from what I
 * follow, the rows the store holds of it, the pages I opened (`opened.json`) and the work on them;
 * built again on each change of one, and when an opened page's day ends.
 *
 * Only my gesture shows a page: `open` is called by the RPC `OpenPage` and by nothing else, a
 * follow is saved by `SaveFollow` alone, and a run counts as an opening only when I launched it
 * myself. No tool, no operation, no address in a text gets there.
 *
 * What it answers is worked out again as soon as one of its parts is another, on the clock of now:
 * what I stop following, and what a day ends, is out at once, without waiting for a stream or a
 * timer (which a Mac asleep holds back).
 */

export const OPENED_FILE = "opened.json"

export const OpenedFile = Schema.Struct({
  version: Schema.Literal(1),
  items: Schema.Array(Schema.Struct({ page: Schema.String, at: Schema.Number })),
})
export type OpenedFile = typeof OpenedFile.Type

export const NOTHING_OPENED: OpenedFile = { version: 1, items: [] }

export interface Shown {
  /** Whether Claude may read the page `id` without asking, now. */
  readonly has: (id: string) => boolean
  /** Why it is shown, `null` when it is not. */
  readonly why: (id: string) => ShownWhy | null
  /** Every page shown now. */
  readonly ids: () => ReadonlySet<string>
  /**
   * The page a text of Claude's names: its id, its address, or the key of a page shown (in any
   * case); `null` when it names none, or a key two pages shown have. Naming a page never shows it:
   * `has` tells.
   */
  readonly find: (text: string) => string | null
  /** The pages I opened that are still shown for it, latest opening first. */
  readonly opened: () => ReadonlyArray<OpenedEntry>
  /** My gesture: shown for a day from now. */
  readonly open: (id: string) => Effect.Effect<void>
  /** My gesture: no longer opened, whatever works on it. A page I follow stays shown. */
  readonly close: (id: string) => Effect.Effect<void>
  /** At once, then after each change of the set or of what I opened. */
  readonly changes: Stream.Stream<void>
}

/** The rows held of a followed database, as they were read: for its source and its view then. */
interface RowsRead {
  readonly source: string
  readonly view: string | null
  readonly ids: ReadonlySet<string>
}

/** What the store holds that decides here. */
interface Copy {
  /** By `Follow.id`. */
  readonly rows: ReadonlyMap<string, RowsRead>
  /** The pages that have each key, in lower case. */
  readonly keys: ReadonlyMap<string, ReadonlySet<string>>
}

/** What is shown, with all it was worked out from: any other part, and it is worked out again. */
interface Known {
  readonly follows: ReadonlyArray<Follow>
  readonly rows: Copy["rows"]
  readonly opened: ReadonlyArray<OpenedEntry>
  readonly working: ReadonlySet<string>
  /** When the first of the pages opened expires. */
  readonly endsAt: number
  readonly shown: ReadonlyMap<string, ShownWhy>
  readonly ids: ReadonlySet<string>
}

/** What was last told by `changes`. */
interface Told {
  readonly shown: ReadonlyMap<string, ShownWhy>
  readonly opened: ReadonlyArray<OpenedEntry>
}

const sameWhy = (a: ShownWhy, b: ShownWhy | undefined): boolean =>
  a._tag === "Followed"
    ? b?._tag === "Followed" && a.follow === b.follow
    : b?._tag === "Opened" && a.until === b.until

const sameTold = (a: Told, b: Told): boolean =>
  a.shown.size === b.shown.size &&
  a.opened.length === b.opened.length &&
  a.opened.every(
    (entry, at) => entry.page === b.opened[at]?.page && entry.at === b.opened[at]?.at,
  ) &&
  [...a.shown].every(([page, why]) => sameWhy(why, b.shown.get(page)))

/** At most this long between two looks at the clock: a timer does not count the time asleep. */
const LOOK_EVERY_MS = 60_000

export const makeShown = ({
  follows,
  work,
}: {
  readonly follows: Follows
  readonly work: Work
}): Effect.Effect<Shown, FileTooNew, PluginFiles | Runs | Store | Scope.Scope> =>
  Effect.gen(function* () {
    const files = yield* PluginFiles
    const store = yield* Store
    const runs = yield* Runs
    const clock = yield* Clock.Clock
    const file = yield* files.file(OPENED_FILE, {
      schema: OpenedFile,
      version: 1,
      empty: NOTHING_OPENED,
      mode: 0o600,
    })
    const startedAt = clock.currentTimeMillisUnsafe()
    // An opening to come (the clock went back since) would show its page for longer than a day.
    const kept = (yield* file.read).items.map(({ page, at }) => ({
      page,
      at: Math.min(at, startedAt),
    }))
    const opened = yield* SubscriptionRef.make<ReadonlyArray<OpenedEntry>>(
      kept.reduce<ReadonlyArray<OpenedEntry>>(openedWith, []),
    )
    const lock = yield* Semaphore.make(1)

    const readCopy = Effect.gen(function* () {
      const rows = new Map<string, RowsRead>()
      const keys = new Map<string, Set<string>>()
      const named = (key: string | null, page: string) => {
        if (key === null) return
        const name = key.toLowerCase()
        keys.set(name, (keys.get(name) ?? new Set()).add(page))
      }
      const databases = follows.all().filter(isDatabase)
      for (const { id, what } of databases) {
        const found = yield* store.rows({
          kind: PAGE,
          source: { name: FOLLOWED, key: id },
          where: { source: what.source },
        })
        rows.set(id, {
          source: what.source,
          view: what.view,
          ids: new Set(found.map((row) => String(row.id))),
        })
        if (what.use.key === null) continue
        for (const row of found) {
          const page = pageRowOf(row)
          if (page !== null) named(pageOf(page, what.use).key, page.id)
        }
      }
      // A page I opened may be a row of a database I follow, out of its view: it has a key too.
      for (const { page: id } of yield* SubscriptionRef.get(opened)) {
        const row = yield* store.get(PAGE, id)
        const page = row._tag === "Some" ? pageRowOf(row.value) : null
        if (page === null) continue
        for (const { what } of databases) {
          if (what.source === page.source) named(pageOf(page, what.use).key, id)
        }
      }
      return { rows, keys } satisfies Copy
    })
    const copy = yield* SubscriptionRef.make<Copy>(yield* readCopy)

    let known: Known | null = null
    const current = (): Known => {
      const now = clock.currentTimeMillisUnsafe()
      const parts = {
        follows: follows.all(),
        rows: SubscriptionRef.getUnsafe(copy).rows,
        opened: SubscriptionRef.getUnsafe(opened),
        working: work.working(),
      }
      if (
        known !== null &&
        now < known.endsAt &&
        known.follows === parts.follows &&
        known.rows === parts.rows &&
        known.opened === parts.opened &&
        known.working === parts.working
      ) {
        return known
      }
      // The rows of a database are those of the view I follow now, never of the one before it.
      const rows = new Map(
        parts.follows.filter(isDatabase).flatMap(({ id, what }) => {
          const read = parts.rows.get(id)
          return read !== undefined && read.source === what.source && read.view === what.view
            ? [[id, read.ids] as const]
            : []
        }),
      )
      const shown = shownOf({ ...parts, rows, now })
      known = {
        ...parts,
        endsAt: nextEndOf(parts.opened, now) ?? Number.POSITIVE_INFINITY,
        shown,
        ids: new Set(shown.keys()),
      }
      return known
    }
    const openedNow = () =>
      stillOpened({
        opened: SubscriptionRef.getUnsafe(opened),
        working: work.working(),
        now: clock.currentTimeMillisUnsafe(),
      })

    const told = yield* SubscriptionRef.make<Told>({ shown: current().shown, opened: openedNow() })

    /** Changes what I opened, in memory then in its file, forgets what expired, and tells. */
    const change = (
      f: (entries: ReadonlyArray<OpenedEntry>) => ReadonlyArray<OpenedEntry> = (entries) => entries,
    ) =>
      lock
        .withPermits(1)(
          Effect.gen(function* () {
            const before = yield* SubscriptionRef.get(opened)
            const after = stillOpened({
              opened: f(before),
              working: work.working(),
              now: yield* Clock.currentTimeMillis,
            })
            if (after.length !== before.length || after.some((entry, at) => entry !== before[at])) {
              yield* SubscriptionRef.set(opened, after)
              yield* file.write({ version: 1, items: after })
            }
            const next = { shown: current().shown, opened: after }
            if (!sameTold(yield* SubscriptionRef.get(told), next)) {
              yield* SubscriptionRef.set(told, next)
            }
          }),
        )
        .pipe(Effect.uninterruptible)

    yield* change()

    // The copy is read again when it, what I follow or what I opened changes. The rows asked for
    // here are of no source: none comes, only the word that the kind was written.
    yield* Stream.mergeAll(
      [
        store.watch({ kind: PAGE, where: { source: "" } }).pipe(Stream.map(() => undefined)),
        follows.changes,
        SubscriptionRef.changes(opened).pipe(Stream.map(() => undefined)),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.debounce("50 millis"),
      Stream.runForEach(() =>
        readCopy.pipe(
          Effect.flatMap((next) => SubscriptionRef.set(copy, next)),
          Effect.andThen(change()),
        ),
      ),
      Effect.forkScoped,
    )
    yield* work.changes.pipe(
      Stream.runForEach(() => change()),
      Effect.forkScoped,
    )

    // My launches, each once: those of before are in the file already, or were closed since.
    let launchedAt = startedAt
    yield* runs.changes.pipe(
      Stream.runForEach((all) => {
        const launched = launchedOf(all, launchedAt)
        if (launched.length === 0) return Effect.void
        launchedAt = Math.max(...launched.map(({ at }) => at))
        return change((entries) => launched.reduce(openedWith, entries))
      }),
      Effect.forkScoped,
    )

    // What expires leaves the file, and is told.
    yield* Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const end = nextEndOf(yield* SubscriptionRef.get(opened), now)
      yield* Effect.sleep(end === null ? LOOK_EVERY_MS : Math.min(end - now, LOOK_EVERY_MS))
      yield* change()
    }).pipe(Effect.forever, Effect.forkScoped)

    const has = (id: string): boolean => current().shown.has(id)

    const find = (text: string): string | null => {
      const named = parsePage(text)
      if (named !== null) return named
      const pages = SubscriptionRef.getUnsafe(copy).keys.get(text.trim().toLowerCase())
      const [only, ...others] = [...(pages ?? [])].filter(has)
      return only !== undefined && others.length === 0 ? only : null
    }

    const open = Effect.fn("notion.Shown.open")(function* (id: string) {
      const at = yield* Clock.currentTimeMillis
      yield* change((entries) => openedWith(entries, { page: id, at }))
    })

    const close = Effect.fn("notion.Shown.close")(function* (id: string) {
      yield* change((entries) => entries.filter((entry) => entry.page !== id))
    })

    return {
      has,
      why: (id) => current().shown.get(id) ?? null,
      ids: () => current().ids,
      find,
      opened: openedNow,
      open,
      close,
      changes: SubscriptionRef.changes(told).pipe(Stream.map(() => undefined)),
    }
  })
