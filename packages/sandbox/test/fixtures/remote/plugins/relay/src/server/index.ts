import { literal } from "@daive/sdk/i18n"
import {
  defineServerPlugin,
  defineStore,
  failOnStatus,
  PluginSettings,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { Effect, Layer, Schema } from "effect"
import { HttpClient } from "effect/http"

/** Its one data source, and the one instance its layer opens. */
export const SOURCE = "items"
export const INSTANCE = "all"

const RelaySettings = Schema.Struct({ address: Schema.String })

/** What the outside service answers at `<address>/items`. */
export const Items = Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String }))

const failed = (transport: boolean) =>
  new SourceFailed({ message: literal("The service could not be read."), transport })

/**
 * Reads the items of the service at its setting `address` into its store, on the store's
 * cadence: none while no address is set.
 */
const Reader = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* Store
    const settings = yield* PluginSettings
    const http = yield* HttpClient.HttpClient
    const source = yield* store.source<Record<string, never>>(SOURCE, {
      read: () =>
        Effect.gen(function* () {
          const { address } = yield* settings
            .read(RelaySettings)
            .pipe(Effect.mapError(() => failed(false)))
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
    })
    yield* source.open(INSTANCE, {})
  }),
)

export default defineServerPlugin({
  layer: Reader,
  settings: [{ type: "text", name: "address", label: literal("Address"), default: "" }],
  store: defineStore({
    kinds: { item: { id: "string", fields: { title: "string" } } },
    sources: { [SOURCE]: { label: literal("Items"), kinds: ["item"] } },
  }),
})
