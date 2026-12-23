import {
  ChannelFailed,
  type ChannelReader,
  type ChannelSignal,
  type Connection,
  PluginSettings,
  type RowRef,
} from "@daive/sdk/server"
import { Effect, Schema, Stream } from "effect"
import { Socket } from "effect/socket"
import { SlackMessages as M } from "../../messages.ts"
import { LIVE_KEY, SlackPlugin } from "../../shared/index.ts"
import { OpenAnswer } from "../domain/answers.ts"
import { MISSING_SCOPE } from "../domain/errors.ts"
import type { SlackConnection, SlackWeb } from "./web.ts"

/**
 * The live connection (Slack's Socket Mode): the one file that speaks on it. The core opens it,
 * opens it again and shows how it goes (`Store.channel`); here is what Slack says on it.
 *
 * The address Slack gives holds a ticket that opens a connection: it is in no trace, log nor
 * error, and it is opened only when it is Slack's own.
 */

/** What a frame says, its payload left as it came. */
const Frame = Schema.fromJsonString(
  Schema.Struct({
    type: Schema.optionalKey(Schema.String),
    envelope_id: Schema.optionalKey(Schema.String),
    num_connections: Schema.optionalKey(Schema.Number),
    payload: Schema.optionalKey(Schema.Unknown),
  }),
)
const readFrame = Schema.decodeUnknownOption(Frame)
const readPayload = Schema.decodeUnknownOption(Schema.Struct({ event: Schema.Unknown }))

/** Who hears what Slack says. */
export interface Listener {
  /** Whether it is `alone` to be told, or shares what Slack says with another connection. */
  readonly opened: (alone: boolean) => Effect.Effect<void>
  /** It ended, whether or not it had opened. */
  readonly closed: Effect.Effect<void>
  /** Anything but an event. */
  readonly alive: Effect.Effect<void>
  /** An event: the rows it changes. */
  readonly heard: (event: unknown) => Effect.Effect<ReadonlyArray<RowRef>>
}

/**
 * Whether Daive opens `address`, which Slack gave: one of Slack's own, over TLS; or one of this
 * machine, when the API itself is there, as the sandbox's.
 */
export const isSocketAddress = (address: string, api: string): boolean => {
  if (!URL.canParse(address) || !URL.canParse(api)) return false
  const { protocol, hostname } = new URL(address)
  return (
    (protocol === "wss:" && hostname.endsWith(".slack.com")) ||
    (protocol === "ws:" && hostname === "127.0.0.1" && new URL(api).hostname === "127.0.0.1")
  )
}

const lost = () => new ChannelFailed({ message: M.text("channel.lost"), reason: "lost" })

/** How the live connection is opened and listened to. Everything it hears goes to `listener`. */
export const makeSocket = (parts: {
  readonly web: SlackWeb
  readonly connection: Connection<SlackConnection>
  readonly listener: Listener
}): Effect.Effect<ChannelReader, never, PluginSettings | Socket.WebSocketConstructor> =>
  Effect.gen(function* () {
    const { web, connection, listener } = parts
    const settings = yield* PluginSettings
    const sockets = yield* Socket.WebSocketConstructor

    /** The address of a new connection, asked for with the app's own token. */
    const addressOf = Effect.gen(function* () {
      const { url } = yield* connection.current.pipe(
        Effect.mapError(({ message }) => new ChannelFailed({ message, reason: "notSetUp" })),
      )
      const token = yield* settings.secret(SlackPlugin.settings.appToken)
      if (token === null) {
        return yield* new ChannelFailed({ message: M.text("state.notLive"), reason: "notSetUp" })
      }
      const answer = yield* web.read({ url, token }, "apps.connections.open", {}, OpenAnswer).pipe(
        Effect.mapError((error) =>
          error.code === MISSING_SCOPE
            ? new ChannelFailed({
                message: M.text("scope.missing", { scope: "connections:write" }),
                reason: "refused",
              })
            : connection.channelFailedOf(error),
        ),
      )
      if (!isSocketAddress(answer.url, url)) {
        return yield* new ChannelFailed({ message: M.text("channel.address"), reason: "refused" })
      }
      return answer.url
    })

    return {
      connect: Stream.unwrap(
        Effect.gen(function* () {
          const socket = yield* Socket.makeWebSocket(yield* addressOf).pipe(
            Effect.provideService(Socket.WebSocketConstructor, sockets),
          )
          const pull = yield* Socket.readerString(socket)
          const { write } = yield* socket.writer
          yield* Effect.addFinalizer(() => listener.closed)

          /** What one frame says, `null` for the end: Slack asks to come back. */
          const signalOf = (text: string) =>
            Effect.gen(function* (): Effect.fn.Return<ChannelSignal | null, Socket.SocketError> {
              const frame = readFrame(text)
              const { type, envelope_id, num_connections, payload } =
                frame._tag === "Some" ? frame.value : {}
              // Before anything is made of it: Slack says again what is not acknowledged in time.
              if (envelope_id !== undefined) yield* write(JSON.stringify({ envelope_id }))
              if (type === "hello") {
                const alone = num_connections === 1
                yield* listener.opened(alone)
                return { _tag: "Opened", alone }
              }
              yield* listener.alive
              if (type === "disconnect") return null
              const event = readPayload(payload)
              if (type !== "events_api" || event._tag === "None") return { _tag: "Alive" }
              const rows = yield* listener.heard(event.value.event)
              return rows.length === 0
                ? { _tag: "Alive" }
                : { _tag: "Ring", source: "live", key: LIVE_KEY, rows }
            })

          return Stream.fromPull(Effect.succeed(pull)).pipe(
            Stream.mapEffect(signalOf),
            Stream.takeWhile((signal) => signal !== null),
            Stream.mapError(lost),
          )
        }).pipe(Effect.catchTag("SocketError", () => Effect.fail(lost()))),
      ),
    }
  })
