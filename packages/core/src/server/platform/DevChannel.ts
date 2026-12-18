import { Context, Effect, Layer, Queue, Stream } from "effect"
import {
  type ReloadAsked,
  type Reloaded,
  type RestartAsked,
  toServerOf,
} from "../../project/index.ts"

/**
 * What the `daive` command that watches this server says to it, and what it answers: the command
 * decides from the files it watches (`changeOf`), the server swaps. Over Node's IPC channel, which
 * the command opens for `dev` and `sandbox --watch` alone; `start`, a sandbox without `--watch` and
 * the tests have none (`none`).
 */
export class DevChannel extends Context.Service<
  DevChannel,
  {
    /** Whether a `daive` command watches this server's sources: `dev`, `sandbox --watch`. */
    readonly watched: boolean
    /** What the command asks, as it comes. */
    readonly asked: Stream.Stream<ReloadAsked>
    /** Answers the command, or asks it to start the server again. */
    readonly tell: (message: Reloaded | RestartAsked) => Effect.Effect<void>
  }
>()("@daive/core/server/platform/DevChannel") {
  /** Nobody watches: nothing is asked, nothing is told. */
  static readonly none: Layer.Layer<DevChannel> = Layer.succeed(
    DevChannel,
    DevChannel.of({
      watched: false,
      asked: Stream.never,
      tell: Effect.fn("platform.DevChannel.tell")(function* (_message: Reloaded | RestartAsked) {
        yield* Effect.void
      }),
    }),
  )

  /**
   * The channel of this process (`process.send`, present when the command opened it): watched. It
   * never keeps the process alive (`process.channel.unref()`); a message that is not one of the
   * command's is ignored.
   */
  static readonly layerProcess: Layer.Layer<DevChannel> = Layer.effect(
    DevChannel,
    Effect.gen(function* () {
      const asked = yield* Queue.unbounded<ReloadAsked>()
      const listener = (message: unknown) => {
        const read = toServerOf(message)
        if (read !== null) Queue.offerUnsafe(asked, read)
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          process.on("message", listener)
          process.channel?.unref()
        }),
        () => Effect.sync(() => process.off("message", listener)),
      )
      return DevChannel.of({
        watched: typeof process.send === "function",
        asked: Stream.fromQueue(asked),
        tell: Effect.fn("platform.DevChannel.tell")(function* (message: Reloaded | RestartAsked) {
          yield* Effect.sync(() => {
            // A command that went away closed the channel: nobody is left to tell.
            if (process.connected) process.send?.(message)
          })
        }),
      })
    }),
  )

  /** A channel of a test: what it offers `asked` is asked, what is told goes to `told`. */
  static readonly layerTest = (
    asked: Queue.Dequeue<ReloadAsked>,
    told: Queue.Enqueue<Reloaded | RestartAsked>,
  ): Layer.Layer<DevChannel> =>
    Layer.succeed(
      DevChannel,
      DevChannel.of({
        watched: true,
        asked: Stream.fromQueue(asked),
        tell: Effect.fn("platform.DevChannel.tell")(function* (message: Reloaded | RestartAsked) {
          yield* Queue.offer(told, message)
        }),
      }),
    )
}
