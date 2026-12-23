/**
 * The pictures of a browser's page, from the port agent-browser streams them on. Only its frames
 * are read: it also repeats to every client the commands it is given, values included.
 */

import { Context, Effect, Layer, Option, Queue, Schema, Stream } from "effect"
import type { Frame } from "../../shared/index.ts"

const Message = Schema.Struct({
  type: Schema.Literal("frame"),
  seq: Schema.Number,
  data: Schema.String,
  metadata: Schema.Struct({ deviceWidth: Schema.Number, deviceHeight: Schema.Number }),
})
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Message))

/** At most ten pictures a second, the latest each time: the server keeps none back. */
const addressOf = (port: number) => `ws://127.0.0.1:${port}/?maxFps=10`

export class PageFeed extends Context.Service<
  PageFeed,
  {
    /** The pictures of the browser streaming on `port`, until it stops. */
    readonly frames: (port: number) => Stream.Stream<Frame>
    /**
     * Sends my inputs to that browser, in order. Unlike a command, an input is repeated to no
     * other client of the stream.
     */
    readonly send: (
      port: number,
      messages: ReadonlyArray<Readonly<Record<string, unknown>>>,
    ) => Effect.Effect<void>
  }
>()("browser/PageFeed") {
  static readonly layer = Layer.effect(
    PageFeed,
    Effect.gen(function* () {
      /** One socket for inputs by browser, kept while it lives. */
      const sockets = new Map<number, Promise<WebSocket>>()
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          for (const socket of sockets.values()) {
            void socket.then((open) => open.close()).catch(() => {})
          }
        }),
      )

      const socketTo = (port: number) => {
        const found = sockets.get(port)
        if (found !== undefined) return found
        const opening = new Promise<WebSocket>((done, fail) => {
          const socket = new WebSocket(addressOf(port))
          socket.addEventListener("open", () => done(socket))
          socket.addEventListener("close", () => sockets.delete(port))
          socket.addEventListener("error", () => {
            sockets.delete(port)
            fail(new Error("closed"))
          })
        })
        sockets.set(port, opening)
        return opening
      }

      return PageFeed.of({
        send: Effect.fn("browser.PageFeed.send")(function* (port, messages) {
          yield* Effect.tryPromise(async () => {
            const socket = await socketTo(port)
            for (const message of messages) socket.send(JSON.stringify(message))
          }).pipe(Effect.ignore)
        }),
        frames: (port) =>
          Stream.callback<Frame>(
            (queue) =>
              Effect.gen(function* () {
                const socket = yield* Effect.acquireRelease(
                  Effect.sync(() => new WebSocket(addressOf(port))),
                  (socket) => Effect.sync(() => socket.close()),
                )
                const end = () => Queue.endUnsafe(queue)
                socket.addEventListener("close", end)
                socket.addEventListener("error", end)
                socket.addEventListener("message", (event) => {
                  const read = decode(event.data)
                  if (Option.isNone(read)) return
                  const { seq, data, metadata } = read.value
                  Queue.offerUnsafe(queue, {
                    seq,
                    image: data,
                    width: metadata.deviceWidth,
                    height: metadata.deviceHeight,
                  })
                })
              }),
            // The latest only: a slow reader misses the old ones.
            { bufferSize: 1, strategy: "sliding" },
          ),
      })
    }),
  )
}
