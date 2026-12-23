import {
  type ChannelStatus,
  channelId,
  PlatformMessages,
  Refused,
  StoreMessages,
  type Text,
} from "@daive/sdk/contracts"
import {
  ChannelFailed,
  type ChannelReader,
  type ChannelSignal,
  type RowRef,
} from "@daive/sdk/server"
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  Layer,
  Option,
  Queue,
  Random,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { Redactor } from "../../platform/index.ts"
import {
  afterEnding,
  type Ending,
  NO_TRIES,
  OPENING_MS,
  type Reopening,
  reopens,
  type Tries,
} from "../domain/channel.ts"
import { scrubbedText } from "../domain/rows.ts"
import { DataSources } from "./DataSources.ts"
import { Stores } from "./Stores.ts"

/** A channel its plugin gave its reader. */
interface Opened {
  readonly id: string
  /** It is to be closed and opened again now: kept here, since a ring may be lost to a race. */
  rung: boolean
  /** Rung with it: what the channel hears. */
  readonly bell: Queue.Queue<void>
}

/** A connection that ended, open since `openedAt` (`null` when it never opened). */
interface Ended {
  readonly ending: Ending
  readonly message: Text | null
  readonly openedAt: number | null
}

const lost = (key: "noAnswer" | "quiet"): ChannelFailed =>
  new ChannelFailed({ message: StoreMessages.text(`channelLost.${key}`), reason: "lost" })

/**
 * What a bug died of, as the log may say it: its name and where, never its message, which may
 * quote the address of the connection, and with it the ticket that opens it.
 */
const whereOf = (cause: Cause.Cause<unknown>): string => {
  const defect = Cause.squash(cause)
  if (!(defect instanceof Error)) return typeof defect
  const frames = (defect.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line))
  return [defect.name, ...frames].join("\n")
}

/**
 * The channels the plugins open to their services: one fiber each, which opens a connection,
 * listens to it and opens another when it ends, spaced out by `domain/channel.ts`.
 *
 * A signal only names what `DataSources` reads again (`ring`): a source its channel declares, the
 * key of an instance, ids of rows. The rest of what the service sent never gets here, and nothing of
 * it is logged, traced nor told, no more than the address of the connection.
 *
 * Each connection that opens has what the channel speaks for read again in whole, since a service
 * does not say again what a cut missed. The pause of the automations closes nothing: reading
 * starts nothing.
 */
export class Channels extends Context.Service<
  Channels,
  {
    /**
     * Opens the channel `name` of the plugin `owner` through `reader`, and keeps it open until the
     * scope closes, its connection first. Each element of `changes` (a setting or a secret of the
     * plugin that changed) closes it and opens it again, a refused one included. A channel the
     * plugin did not declare, or that has a reader already, dies.
     */
    readonly channel: (
      owner: string,
      name: string,
      reader: ChannelReader,
      changes: Stream.Stream<unknown>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** Every channel, by id, at once and then on every change. */
    readonly statuses: Stream.Stream<ReadonlyArray<ChannelStatus>>
    /** Closes the channel `id` and opens it again now. Refused when no plugin opens it. */
    readonly reconnect: (id: string) => Effect.Effect<void, Refused>
    /**
     * The machine slept: each channel is closed and opened again, but one that was refused or that
     * its service asked to wait. A connection that died meanwhile does not always say so.
     */
    readonly slept: Effect.Effect<void>
  }
>()("@daive/core/server/store/Channels") {
  static readonly layer = Layer.effect(
    Channels,
    Effect.gen(function* () {
      const stores = yield* Stores
      const dataSources = yield* DataSources
      const redactor = yield* Redactor
      const statuses = yield* SubscriptionRef.make<ReadonlyArray<ChannelStatus>>([])
      const channels = new Map<string, Opened>()

      const setStatus = (id: string, change: Partial<ChannelStatus>) =>
        SubscriptionRef.update(statuses, (held) =>
          held.map((status) => (status.id === id ? { ...status, ...change } : status)),
        )

      /** Has the channel closed and opened again, unless `why` changes nothing to how it stands. */
      const reopen = (channel: Opened, why: Reopening) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const status = (yield* SubscriptionRef.get(statuses)).find((one) => one.id === channel.id)
          if (status === undefined || !reopens(why, status, now)) return
          channel.rung = true
          yield* Queue.offer(channel.bell, undefined)
        })

      /** One connection of the channel, listened to until it ends. */
      const listen = (
        id: string,
        owner: string,
        sources: ReadonlyArray<string>,
        reader: ChannelReader,
      ) =>
        Effect.gen(function* () {
          const connection = yield* Effect.scope
          const works = yield* Deferred.make<void>()
          let openedAt: number | null = null
          let heardAt = 0
          /** Whether it is alone, once it opened, and what holds the sources as spoken for. */
          let alone: boolean | null = null
          let spoken: Scope.Closeable | null = null

          const opened = (now: number, isAlone: boolean) =>
            Effect.gen(function* () {
              if (alone === isAlone) return
              alone = isAlone
              openedAt ??= now
              yield* Deferred.succeed(works, undefined)
              yield* setStatus(id, {
                state: isAlone ? "open" : "shared",
                since: now,
                lastSignalAt: null,
                nextAt: null,
                message: null,
              })
              if (spoken !== null) yield* Scope.close(spoken, Exit.void)
              spoken = yield* Scope.fork(connection)
              yield* dataSources.spokenFor(owner, sources, isAlone).pipe(Scope.provide(spoken))
            })

          const heard = (signal: ChannelSignal) =>
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis
              heardAt = now
              if (signal._tag === "Opened") return yield* opened(now, signal.alone)
              if (signal._tag === "Alive") return
              if (!sources.includes(signal.source)) {
                return yield* Effect.logDebug(
                  "A channel named a source it does not speak for",
                ).pipe(Effect.annotateLogs({ channel: id }))
              }
              yield* setStatus(id, { lastSignalAt: now })
              yield* dataSources.ring(owner, signal.source, {
                ...(signal.key === undefined ? {} : { key: signal.key }),
                ...(signal.rows === undefined
                  ? {}
                  : { rows: signal.rows.map((row): RowRef => ({ kind: row.kind, id: row.id })) }),
              })
            })

          /** Fails once it takes too long to open, or says nothing for too long since. */
          const watch: Effect.Effect<never, ChannelFailed> = Effect.gen(function* () {
            yield* Deferred.await(works).pipe(
              Effect.timeoutOrElse({
                duration: OPENING_MS,
                orElse: () => Effect.fail(lost("noAnswer")),
              }),
            )
            const { quietMs } = reader
            if (quietMs === undefined) return yield* Effect.never
            while (true) {
              const left = heardAt + quietMs - (yield* Clock.currentTimeMillis)
              if (left <= 0) return yield* lost("quiet")
              yield* Effect.sleep(left)
            }
          })

          const exit = yield* Effect.exit(
            Effect.raceFirst(Stream.runForEach(reader.connect, heard), watch),
          )
          const ended = (ending: Ending, message: Text | null): Ended => ({
            ending,
            message,
            openedAt,
          })
          if (Exit.isSuccess(exit)) return ended({ _tag: "Ended" }, null)
          const { cause } = exit
          // An interruption seen here is the plugin's own (a queue shut down with its socket): one of
          // the channel stops this fiber before it gets here. Its connection is lost, as by a bug.
          const failed = Option.getOrUndefined(Cause.findErrorOption(cause))
          if (failed === undefined) {
            yield* Effect.logError("A channel died: a bug of its plugin").pipe(
              Effect.annotateLogs({ channel: id, where: whereOf(cause) }),
            )
            return ended({ _tag: "Failed", reason: "lost" }, PlatformMessages.text("unexpected"))
          }
          return ended(
            { _tag: "Failed", reason: failed.reason, retryAfterMs: failed.retryAfterMs },
            scrubbedText(yield* redactor.scrubber, failed.message),
          )
        }).pipe(Effect.scoped)

      /** Opens the channel, again and again, until it is interrupted. */
      const keep = (
        channel: Opened,
        owner: string,
        sources: ReadonlyArray<string>,
        reader: ChannelReader,
      ) =>
        Effect.gen(function* () {
          const { id } = channel
          let tries: Tries = NO_TRIES
          const rung = Effect.gen(function* () {
            while (!channel.rung) yield* Queue.take(channel.bell)
            return null
          })
          /** Stands as `connecting`: at first, asked to come back, or on a new footing. */
          const connecting = Effect.flatMap(Clock.currentTimeMillis, (since) =>
            setStatus(id, { state: "connecting", since, nextAt: null, message: null }),
          )
          while (true) {
            const ended = yield* Effect.raceFirst(listen(id, owner, sources, reader), rung)
            if (ended === null || channel.rung) {
              channel.rung = false
              tries = NO_TRIES
              yield* connecting
              continue
            }
            const at = yield* Clock.currentTimeMillis
            const after = afterEnding(tries, ended.ending, {
              openedAt: ended.openedAt,
              at,
              chance: yield* Random.next,
            })
            tries = after.tries
            const { next } = after
            if (next._tag === "Now") {
              yield* connecting
              continue
            }
            const before = (yield* SubscriptionRef.get(statuses)).find((one) => one.id === id)
            yield* setStatus(id, {
              state: next.state,
              // Lost since it fell: the tries that failed meanwhile do not move it.
              since: before?.state === next.state ? before.since : at,
              nextAt: next._tag === "At" ? next.at : null,
              message: ended.message ?? StoreMessages.text("channelLost.ends"),
            })
            yield* next._tag === "Held" ? rung : Effect.raceFirst(Effect.sleep(next.at - at), rung)
            if (channel.rung) {
              channel.rung = false
              tries = NO_TRIES
              yield* connecting
            } else {
              yield* setStatus(id, { nextAt: null })
            }
          }
        })

      const channel = Effect.fn("store.Channels.channel")(function* (
        owner: string,
        name: string,
        reader: ChannelReader,
        changes: Stream.Stream<unknown>,
      ) {
        const declared = yield* stores.channel(owner, name)
        const id = channelId(owner, name)
        if (channels.has(id)) {
          return yield* Effect.die(new Error(`${owner} gives its channel ${name} two readers.`))
        }
        const made: Opened = { id, rung: false, bell: yield* Queue.sliding<void>(1) }
        const since = yield* Clock.currentTimeMillis
        yield* Effect.acquireRelease(
          Effect.andThen(
            Effect.sync(() => channels.set(id, made)),
            SubscriptionRef.update(statuses, (held) =>
              [
                ...held,
                {
                  id,
                  owner,
                  label: declared.label,
                  sources: declared.sources,
                  state: "connecting" as const,
                  since,
                  lastSignalAt: null,
                  nextAt: null,
                  message: null,
                },
              ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
            ),
          ),
          () =>
            Effect.andThen(
              Effect.sync(() => channels.delete(id)),
              SubscriptionRef.update(statuses, (held) => held.filter((one) => one.id !== id)),
            ),
        )
        yield* changes.pipe(
          Stream.runForEach(() => reopen(made, "changed")),
          Effect.forkScoped,
        )
        yield* Effect.forkScoped(keep(made, owner, declared.sources, reader))
      })

      const reconnect = Effect.fn("store.Channels.reconnect")(function* (id: string) {
        const found = channels.get(id)
        if (found === undefined) {
          return yield* new Refused({ message: StoreMessages.text("unknownChannel") })
        }
        yield* reopen(found, "asked")
      })

      const slept = Effect.suspend(() =>
        Effect.forEach([...channels.values()], (one) => reopen(one, "slept"), { discard: true }),
      ).pipe(Effect.withSpan("store.Channels.slept"))

      return Channels.of({
        channel,
        statuses: SubscriptionRef.changes(statuses),
        reconnect,
        slept,
      })
    }),
  )
}
