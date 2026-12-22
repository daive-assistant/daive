import { fileURLToPath } from "node:url"
import {
  isTextKey,
  keyedAfter,
  type SessionEntry,
  type SessionHoldup,
  type SessionTask,
  type SessionTasksChange,
  type SessionTaskThread,
  type Text,
} from "@daive/sdk/contracts"
import { Clock, Effect, Layer, Option, Stream } from "effect"

/**
 * The test plugins of the core, one folder each (`greeter` touches what a plugin brings on the
 * server). Sessions work in `SESSION_FOLDER` (`sessionFolder.ts`), never here.
 */
export const FIXTURE_PLUGINS = fileURLToPath(new URL("./fixtures/plugins", import.meta.url))

/** The folder of Greeter, the core's test plugin. */
export const GREETER = `${FIXTURE_PLUGINS}/greeter`

/** An error as a client reads it: a tag, and a message that is a `Text` when it is a `Refused`. */
interface Tagged {
  readonly _tag: string
  readonly message: unknown
}

/**
 * The key of a `Text`, `null` for a literal: tests never assert on a sentence. Given an error, the
 * key of its message when it is a `Refused` (TypeScript also sees the `string` of `Error.message`
 * in it), `null` otherwise.
 */
export const keyOf = (given: Text | Tagged | null | undefined): string | null => {
  if (given === null || given === undefined) return null
  if ("_tag" in given) {
    return given._tag === "Refused" ? keyOf(given.message as Text) : null
  }
  return isTextKey(given) ? given.key : null
}

/** A conversation's text: Claude's as is, Daive's by its key (tests never assert on a sentence). */
export const textOf = (text: string | Text): string =>
  typeof text === "string" ? text : isTextKey(text) ? text.key : text.literal

/** The entries of a conversation, up to the end of its `turns`-th turn, one line each. */
export const conversation = <E, R>(
  watch: Stream.Stream<SessionEntry, E, R>,
  turns = 1,
): Effect.Effect<ReadonlyArray<string>, E, R> => {
  let finished = 0
  return watch.pipe(
    Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turns),
    Stream.map(({ event }) =>
      "text" in event ? `${event._tag}: ${textOf(event.text)}` : event._tag,
    ),
    Stream.runCollect,
    Effect.map((entries) => [...entries]),
  )
}

/** The first value of `stream` that `when` accepts. */
export const first = <A, E, R>(
  stream: Stream.Stream<A, E, R>,
  when: (value: A) => boolean = () => true,
): Effect.Effect<A, E, R> =>
  stream.pipe(Stream.filter(when), Stream.runHead, Effect.map(Option.getOrThrow))

/**
 * What `read` gives once `when` accepts it: read again every 20 ms, for two seconds at most, then
 * given as it is (the assertion that follows says what is wrong).
 */
export const eventually = <A, E, R>(
  read: Effect.Effect<A, E, R>,
  when: (value: A) => boolean,
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < 100; attempt++) {
      const value = yield* read
      if (when(value)) return value
      yield* Effect.sleep("20 millis")
    }
    return yield* read
  })

/**
 * A clock `ahead` of the real one (ms), which the test moves forward (`move`); it sleeps as the real
 * one. What waits for a time far away then comes when the test says so, however slow the machine: a
 * time a few hundred ms away may pass before the app even reads it.
 */
export const movableClock = (ahead = 0) => ({
  layer: Layer.effect(
    Clock.Clock,
    Effect.map(Clock.Clock, (real): Clock.Clock => {
      const millis = () => real.currentTimeMillisUnsafe() + ahead
      const nanos = () => real.currentTimeNanosUnsafe() + BigInt(ahead) * 1_000_000n
      return {
        currentTimeMillisUnsafe: millis,
        currentTimeMillis: Effect.sync(millis),
        currentTimeNanosUnsafe: nanos,
        currentTimeNanos: Effect.sync(nanos),
        monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),
        monotonicTimeNanos: real.monotonicTimeNanos,
        sleep: (duration) => real.sleep(duration),
      }
    }),
  ),
  move: (ms: number) =>
    Effect.sync(() => {
      ahead += ms
    }),
})

/** The folder of Tally, the core's test plugin with a store, an event and a notice. */
export const TALLY = `${FIXTURE_PLUGINS}/tally`

/** The tasks of a session as a reader of `WatchSessionTasks` holds them. */
export interface HeldTasks {
  readonly tasks: ReadonlyMap<string, SessionTask>
  readonly holdup: SessionHoldup | null
}

/** The tasks a watch of a session's tasks holds once `when` accepts them. */
export const tasksWhen = <E, R>(
  watch: Stream.Stream<SessionTasksChange, E, R>,
  when: (held: HeldTasks) => boolean,
): Effect.Effect<HeldTasks, E, R> =>
  first(
    Stream.scan(
      watch,
      (): HeldTasks => ({ tasks: new Map(), holdup: null }),
      (held, change): HeldTasks => ({
        tasks: keyedAfter(held.tasks, change),
        holdup: change.holdup,
      }),
    ),
    when,
  )

/** The task labelled `label` among those held. */
export const taskLabelled = (held: HeldTasks, label: string): SessionTask | undefined =>
  [...held.tasks.values()].find((task) => task.label === label)

/**
 * The thread of a subagent as a reader of `WatchSessionTask` holds it once `when` accepts it: one
 * line per entry, as `conversation` writes them, from the first kept on.
 */
export const threadWhen = <E, R>(
  watch: Stream.Stream<SessionTaskThread, E, R>,
  when: (lines: ReadonlyArray<string>) => boolean,
): Effect.Effect<ReadonlyArray<string>, E, R> =>
  first(
    Stream.scan(
      watch,
      (): ReadonlyArray<string> => [],
      (held, thread) => [
        ...held.slice(0, Math.max(0, thread.from - thread.earlier)),
        ...thread.entries.map(({ event }) =>
          "text" in event ? `${event._tag}: ${textOf(event.text)}` : event._tag,
        ),
      ],
    ).pipe(
      // The scan's seed is no thread: only what was sent.
      Stream.drop(1),
    ),
    when,
  )
