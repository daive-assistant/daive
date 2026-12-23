import { literal } from "@daive/sdk/i18n"
import {
  ChannelFailed,
  type ChannelSignal,
  defineServerPlugin,
  failOnStatus,
  Journal,
  PluginSettings,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { Effect, Layer, Schema, Stream } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Socket } from "effect/socket"
import { CHANNEL, Relay, SOURCE } from "../shared/plugin.ts"

/** The one instance its layer opens, of its one data source. */
export const INSTANCE = "all"

/** What the outside service answers at `<address>/items`. */
export const Items = Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String }))

const failed = (transport: boolean) =>
  new SourceFailed({ message: literal("The service could not be read."), transport })

/** What the service says on a connection. */
const Said = Schema.Union([
  /** First, once it works: how many connections are open. */
  Schema.Struct({ type: Schema.Literal("hello"), connections: Schema.Number }),
  /** An item changed: to acknowledge by its `ack`. */
  Schema.Struct({ type: Schema.Literal("changed"), ack: Schema.String, item: Schema.String }),
  /** It asks to come back on another connection. */
  Schema.Struct({ type: Schema.Literal("bye") }),
])

const readSaid = Schema.decodeUnknownEffect(Schema.fromJsonString(Said))

const notOpen = (reason: ChannelFailed["reason"], retryAfterMs?: number) =>
  new ChannelFailed({
    message: literal(`The connection is ${reason}.`),
    reason,
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  })

/** Why the service gave no address, by its answer. */
const notGiven = (status: number, retryAfterMs: number | undefined) =>
  status === 401
    ? notOpen("refused")
    : status === 429
      ? notOpen("limited", retryAfterMs)
      : notOpen("lost")

/**
 * Reads the items of the service at its setting `address` into its store, on the store's
 * cadence: none while no address is set. Its channel, once it has a token, asks the service for the
 * address of a connection and listens to what changed there.
 */
const Reader = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* Store
    const settings = yield* PluginSettings
    const http = yield* HttpClient.HttpClient
    const journal = yield* Journal
    const sockets = yield* Socket.WebSocketConstructor
    const source = yield* store.source<Record<string, never>>(SOURCE, {
      read: () =>
        Effect.gen(function* () {
          const { address } = yield* settings.read(Relay.settings)
          if (address === "") return { full: true, rows: { item: [] } }
          const response = yield* http
            .get(`${address}/items`)
            .pipe(Effect.mapError(() => failed(true)))
          if (response.status === 429) {
            // A limit that says for how long: the store waits that long, it is not a failure.
            const limit = yield* Effect.flip(failOnStatus(response)).pipe(Effect.orDie)
            return yield* new SourceFailed({
              message: literal("The service limits the requests."),
              transport: true,
              ...(limit.retryAfterMs === undefined ? {} : { retryAfterMs: limit.retryAfterMs }),
            })
          }
          if (response.status !== 200) return yield* failed(false)
          const items = yield* response.json.pipe(
            Effect.flatMap(Schema.decodeUnknownEffect(Items)),
            Effect.mapError(() => failed(false)),
          )
          return {
            full: true,
            rows: { item: items.map(({ id, title }) => ({ id, data: { title } })) },
          }
        }),
      applied: ({ first, kinds }) =>
        first
          ? Effect.void
          : Effect.forEach(
              kinds.item?.added ?? [],
              ({ id }) =>
                journal.append(Relay.events.item.added, { id, key: String(id), data: {} }),
              { discard: true },
            ),
    })
    yield* source.open(INSTANCE, {})

    /** Asks for the address of a connection, with the token. It holds a ticket: never in an error. */
    const addressOf = Effect.gen(function* () {
      const { address } = yield* settings.read(Relay.settings)
      const token = yield* settings.secret(Relay.settings.token)
      if (address === "" || token === null) return yield* notOpen("notSetUp")
      const response = yield* http
        .execute(
          HttpClientRequest.post(`${address}/connections`).pipe(
            HttpClientRequest.setHeader("authorization", `Bearer ${token.placeholder}`),
          ),
        )
        .pipe(Effect.mapError(() => notOpen("lost")))
      if (response.status !== 200) {
        const { retryAfterMs } = yield* Effect.flip(failOnStatus(response)).pipe(Effect.orDie)
        return yield* notGiven(response.status, retryAfterMs)
      }
      const { url } = yield* response.json.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Schema.Struct({ url: Schema.String }))),
        Effect.mapError(() => notOpen("lost")),
      )
      return url
    })
    yield* store.channel(CHANNEL, {
      connect: Stream.unwrap(
        Effect.gen(function* () {
          const socket = yield* Socket.makeWebSocket(yield* addressOf).pipe(
            Effect.provideService(Socket.WebSocketConstructor, sockets),
          )
          const pull = yield* Socket.readerString(socket)
          const { write } = yield* socket.writer
          return Stream.fromPull(Effect.succeed(pull)).pipe(
            Stream.mapEffect((text) => readSaid(text)),
            Stream.takeWhile((said) => said.type !== "bye"),
            Stream.mapEffect((said) =>
              Effect.gen(function* (): Effect.fn.Return<ChannelSignal, Socket.SocketError> {
                if (said.type !== "changed") {
                  return said.type === "hello"
                    ? { _tag: "Opened", alone: said.connections === 1 }
                    : { _tag: "Alive" }
                }
                yield* write(JSON.stringify({ ack: said.ack }))
                return { _tag: "Ring", source: SOURCE, rows: [{ kind: "item", id: said.item }] }
              }),
            ),
            Stream.mapError(() => notOpen("lost")),
          )
        }).pipe(Effect.catchTag("SocketError", () => Effect.fail(notOpen("lost")))),
      ),
    })
  }),
)

export default defineServerPlugin(Relay, { layer: Reader })
