import type { RunSummary } from "@daive/sdk/contracts"
import { Rules, Runs } from "@daive/sdk/server"
import { Clock, Effect, type Scope, Stream } from "effect"
import { SlackPlugin, type Watch, type WatchesView, type WatchView } from "../../shared/index.ts"
import { hasMoved, newlyProposed, unreadOf, withBrief, withoutAnswered } from "../domain/briefs.ts"
import { type Reference, referencesOf } from "../domain/feed.ts"
import type { SlackFeed } from "./feed.ts"
import type { Notices } from "./notices.ts"
import type { Told } from "./told.ts"
import type { Watches } from "./Watches.ts"

/**
 * What the agents give back of the channels I follow, kept in my watches: the brief of the last run
 * of each channel's own rule that succeeded, once, and the replies it proposes, until I am done with
 * them. The runs are the core's, which keeps them: what ended while Daive was off is taken when it
 * starts. A run that failed changes nothing: what it was to read is read by the next one.
 */
export interface Briefs {
  /** The channels I follow, with where each stands: at once, then on every change. */
  readonly changes: Stream.Stream<WatchesView>
}

const isProposing = (watch: Watch) => watch.replies.some((one) => one.state === "proposed")

export const makeBriefs = (parts: {
  readonly watches: Watches
  readonly feed: SlackFeed
  readonly told: Told
  readonly notices: Pick<Notices, "proposed">
}): Effect.Effect<Briefs, never, Rules | Runs | Scope.Scope> =>
  Effect.gen(function* () {
    const { watches, feed, told, notices } = parts
    const rules = yield* Rules
    const runs = yield* Runs

    /** What was last known to be written in each channel. */
    const lastHeard = new Map<string, ReadonlyArray<Reference>>()

    /**
     * What was written in the channel, as far as Daive knows: the very same list while nothing more
     * was, since a message anywhere in Slack asks for that of every channel I follow.
     */
    const heardIn = (channel: string) =>
      Effect.zipWith(feed.now, told.of(channel), (state, kept) => {
        const next = referencesOf(state, channel, kept)
        const before = lastHeard.get(channel)
        if (before?.length === next.length && next.every((one, n) => one === before[n])) {
          return before
        }
        lastHeard.set(channel, next)
        return next
      })

    /**
     * Changes the watch of `channel`, and whether it did; one that cannot be written stays, and is
     * tried again.
     */
    const update = (channel: string, f: (watch: Watch) => Watch) =>
      watches.update(channel, f).pipe(
        Effect.map((written) => written !== null),
        Effect.catch(({ message }) =>
          Effect.as(
            Effect.logWarning("A channel I follow could not be brought up to date", message),
            false,
          ),
        ),
      )

    /** Takes what `run`, of the rule of `channel`, gave. */
    const takeFrom = (channel: string, { id }: RunSummary, startedAt: number) =>
      Effect.gen(function* () {
        const { outputs } = yield* runs.get(id)
        const heard = yield* heardIn(channel)
        const now = yield* Clock.currentTimeMillis
        const taken = (watch: Watch) => withBrief(watch, { id, startedAt, outputs }, heard, now)
        const watch = watches.now().watches.get(channel)
        if (watch === undefined || taken(watch) === null) return
        let news = 0
        const isWritten = yield* update(channel, (current) => {
          const next = taken(current) ?? current
          news = newlyProposed(current, next, heard).length
          return next
        })
        if (isWritten && news > 0) yield* notices.proposed(channel, news)
      }).pipe(
        // The run is gone meanwhile: a later one says more.
        Effect.catch(({ message }) =>
          Effect.logWarning("What a run gave of a channel I follow could not be read", message),
        ),
      )

    /** Takes the brief of the last run of each channel's rule, among `all`, that ended well. */
    const take = (all: ReadonlyArray<RunSummary>) =>
      Effect.gen(function* () {
        const { watches: held } = watches.now()
        const last = new Map<string, { readonly run: RunSummary; readonly startedAt: number }>()
        for (const run of all) {
          const { launchedBy, startedAt, status } = run
          if (launchedBy._tag !== "Rule" || status !== "succeeded" || startedAt === null) continue
          // A dry run says nothing of what is.
          if (run.shadow === true) continue
          const [owner, channel = ""] = launchedBy.rule.split("/")
          const watch = owner === SlackPlugin.id ? held.get(channel) : undefined
          const readTo = Math.max(watch?.brief?.readTo ?? 0, last.get(channel)?.startedAt ?? 0)
          if (watch !== undefined && startedAt > readTo) last.set(channel, { run, startedAt })
        }
        if (last.size === 0) return
        const saved = yield* rules.list
        for (const [channel, { run, startedAt }] of last) {
          const rule = saved.find((one) => one.id === channel)
          // One of a time I followed the channel before: I stopped since, and all of it is gone.
          if (rule === undefined || run.createdAt < rule.createdAt) continue
          yield* takeFrom(channel, run, startedAt)
        }
      })

    /** What the replies of each channel were last looked at with: the same again changes nothing. */
    const looked = new Map<string, readonly [Watch, ReadonlyArray<Reference>]>()

    /** The replies to threads I answered leave. */
    const leaveAnswered = Effect.suspend(() =>
      Effect.forEach(
        [...watches.now().watches.values()].filter(isProposing),
        (watch) =>
          Effect.gen(function* () {
            const heard = yield* heardIn(watch.channel)
            const [watchBefore, heardBefore] = looked.get(watch.channel) ?? []
            if (watchBefore === watch && heardBefore === heard) return
            if (withoutAnswered(watch, heard) === watch) {
              looked.set(watch.channel, [watch, heard])
              return
            }
            yield* update(watch.channel, (held) => withoutAnswered(held, heard))
          }),
        { discard: true },
      ),
    )

    /** The last view of each channel, and what it was made of. */
    const views = new Map<
      string,
      {
        readonly watch: Watch
        readonly heard: ReadonlyArray<Reference>
        readonly view: WatchView
      }
    >()

    const viewOf = (watch: Watch, name: string | null): Effect.Effect<WatchView> =>
      Effect.gen(function* () {
        const { version: _, paused, replies, ...rest } = watch
        const heard = yield* heardIn(watch.channel)
        const last = views.get(watch.channel)
        if (last?.watch === watch && last.heard === heard && last.view.name === name) {
          return last.view
        }
        const view: WatchView = {
          ...rest,
          name,
          paused: paused === true,
          unread: unreadOf(watch, heard),
          replies: replies.map((one) => ({ ...one, moved: hasMoved(one, heard) })),
        }
        views.set(watch.channel, { watch, heard, view })
        return view
      })

    const view = Effect.gen(function* () {
      const { place } = yield* feed.now
      const { watches: held, unreadable } = watches.now()
      const all = yield* Effect.forEach(held.values(), (watch) =>
        viewOf(watch, place?.channels.get(watch.channel)?.name ?? null),
      )
      return {
        watches: all.toSorted((a, b) => (a.name ?? a.channel).localeCompare(b.name ?? b.channel)),
        unreadable: unreadable.map(({ id, file, reason }) => ({ id, file, reason })),
      }
    })

    const moved = Stream.merge(watches.changes, feed.changes)
    yield* runs.changes.pipe(Stream.runForEach(take), Effect.forkScoped)
    yield* moved.pipe(
      Stream.runForEach(() => leaveAnswered),
      Effect.forkScoped,
    )
    return {
      changes: moved.pipe(
        Stream.mapEffect(() => view),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      ),
    }
  })
