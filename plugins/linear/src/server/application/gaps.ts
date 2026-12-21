import { type FileTooNew, PluginFiles, Store } from "@daive/sdk/server"
import { Clock, Effect, Option, Ref, type Scope, Semaphore, Stream, SubscriptionRef } from "effect"
import {
  EMPTY_IGNORED,
  type Gap,
  gapOf,
  type IgnoredGap,
  IgnoredFile,
  isIgnored,
  LINK_DELAY_MS,
  missingLinkOf,
  type Team,
} from "../../shared/index.ts"
import { issueOfRow } from "../domain/issue.ts"
import { teamsOfRows } from "./sync.ts"
import type { Works } from "./work.ts"

/**
 * Where Linear is behind what Daive sees, kept current: the gap of each issue Daive does something
 * on (`gapOf`), unless I ignored it (`ignored.json` of the plugin's data, silent as long as the gap
 * stays the same, kept as long as the copy holds the issue). When a linked address went missing is kept in memory only: after a restart,
 * its 10 minutes start again from zero.
 */

/** The file of the gaps I ignored, in the plugin's data. */
const IGNORED_FILE = "ignored.json"

/** How often the gaps are computed again with nothing else changing: a link's 10 minutes pass. */
const TICK = "15 seconds"

export interface Gaps {
  /** The gap of the issue `id` now, `null` when none or ignored. */
  readonly of: (id: string) => Gap | null
  /** The ids of the issues with a gap now, in no order. */
  readonly ids: () => ReadonlyArray<string>
  /** At once, then each time the gaps changed. */
  readonly changes: Stream.Stream<void>
  /** Silences these gaps as long as each stays the same. */
  readonly ignore: (items: ReadonlyArray<IgnoredGap>) => Effect.Effect<void>
}

export const makeGaps = (input: {
  readonly works: Works
}): Effect.Effect<Gaps, FileTooNew, Store | PluginFiles | Scope.Scope> =>
  Effect.gen(function* () {
    const { works } = input
    const store = yield* Store
    const files = yield* PluginFiles
    const file = yield* files.file(IGNORED_FILE, {
      schema: IgnoredFile,
      version: 1,
      empty: EMPTY_IGNORED,
    })
    const ignored = yield* Ref.make<ReadonlyArray<IgnoredGap>>((yield* file.read).items)
    /** When each missing address was first seen missing, by issue and address. */
    const seen = yield* Ref.make<ReadonlyMap<string, number>>(new Map())
    const current = yield* Ref.make<ReadonlyMap<string, Gap>>(new Map())
    const version = yield* SubscriptionRef.make(0)
    const bump = SubscriptionRef.update(version, (n) => n + 1)
    // One computation or one ignore at a time: what I ignored is never lost between them.
    const lock = yield* Semaphore.make(1)

    const compute = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const teams = new Map<string, Team>(
        teamsOfRows(yield* store.rows({ kind: "team" })).map((team) => [team.id, team]),
      )
      const wasSeen = yield* Ref.get(seen)
      const nowSeen = new Map<string, number>()
      const gaps = new Map<string, Gap>()
      const held = yield* Ref.get(ignored)
      for (const id of yield* works.touched) {
        const row = yield* store.get("issue", id)
        const issue = Option.isSome(row) ? issueOfRow(row.value) : null
        if (issue === null) continue
        const work = yield* works.of(issue)
        const team = teams.get(issue.team.id) ?? null
        const link = missingLinkOf(issue, work)
        const key = link === null ? null : `${id}\u0000${link.url}`
        const since = key === null ? null : (wasSeen.get(key) ?? now)
        if (key !== null && since !== null) nowSeen.set(key, since)
        // What it would be, its 10 minutes passed: an ignored gap is kept while it stays the same.
        const whole = gapOf(issue, work, team, since === null ? null : now - LINK_DELAY_MS, now)
        if (whole !== null && isIgnored(held, id, whole)) continue
        const gap = gapOf(issue, work, team, since, now)
        if (gap !== null) gaps.set(id, gap)
      }
      yield* Ref.set(seen, nowSeen)
      // An issue the copy no longer holds takes what I ignored on it away.
      const kept: Array<IgnoredGap> = []
      for (const one of held) {
        if (Option.isSome(yield* store.get("issue", one.id))) kept.push(one)
      }
      if (kept.length !== held.length) {
        yield* Ref.set(ignored, kept)
        yield* file.write({ version: 1, items: kept })
      }
      const before = yield* Ref.get(current)
      if (JSON.stringify([...before]) !== JSON.stringify([...gaps])) {
        yield* Ref.set(current, gaps)
        yield* bump
      }
    }).pipe(lock.withPermits(1))

    // The gaps follow the work, the copy, the teams and the time.
    yield* compute
    yield* Stream.mergeAll(
      [
        works.changes,
        Stream.map(store.watch({ kind: "issue" }), () => undefined),
        Stream.map(store.watch({ kind: "team" }), () => undefined),
        Stream.tick(TICK),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.debounce("50 millis"),
      Stream.runForEach(() => compute),
      Effect.forkScoped,
    )

    return {
      of: (id) => Ref.getUnsafe(current).get(id) ?? null,
      ids: () => [...Ref.getUnsafe(current).keys()],
      changes: SubscriptionRef.changes(version).pipe(Stream.map(() => undefined)),
      ignore: Effect.fn("linear.Gaps.ignore")(function* (items) {
        const changed = yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* Ref.get(ignored)
            const added = items.filter(
              (one) =>
                !held.some(
                  (was) => was.id === one.id && was.kind === one.kind && was.to === one.to,
                ),
            )
            if (added.length === 0) return false
            const all = [...held, ...added]
            yield* Ref.set(ignored, all)
            yield* file.write({ version: 1, items: all })
            return true
          }),
        )
        if (changed) yield* compute
      }),
    }
  })
