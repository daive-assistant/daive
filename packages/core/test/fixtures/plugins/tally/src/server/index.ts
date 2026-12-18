import { entityRefOf, literal, NewNotification, Refused } from "@daive/sdk/contracts"
import { defineServerPlugin, Events, Journal, Notifications, Store } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { HttpClient } from "effect/http"
import { TallyMessages } from "../messages.ts"
import { Tally } from "../shared/plugin.ts"
import { TallyRpcs } from "../shared/rpcs.ts"
import { Counter, TALLY_STORE } from "./counter.ts"
import { TallyTargets } from "./targets.ts"

const ID = "tally"

const Handlers = TallyRpcs.toLayer(
  Effect.gen(function* () {
    const counter = yield* Counter
    const store = yield* Store
    const journal = yield* Journal
    const events = yield* Events
    const notifications = yield* Notifications
    const http = yield* HttpClient.HttpClient
    return TallyRpcs.of({
      Bump: () => counter.bump,
      Flip: ({ id, own }) => counter.flip(id, own),
      Break: ({ broken }) => counter.setBroken(broken),
      Ticks: ({ parity }) =>
        store
          .rows({ kind: "tick", ...(parity === undefined ? {} : { where: { parity } }) })
          .pipe(
            Effect.map((rows) =>
              rows
                .map((row) => ({ id: Number(row.id), parity: String(row.data.parity) }))
                .sort((a, b) => a.id - b.id),
            ),
          ),
      History: ({ id, kind }) => journal.of(entityRefOf(ID, kind ?? "tick", id)),
      Record: ({ name, id, kind, data, key }) =>
        journal.append({
          name,
          entity: entityRefOf(ID, kind ?? "tick", id),
          ...(data === undefined ? {} : { data }),
          ...(key === undefined ? {} : { key }),
        }),
      Dispatch: ({ name, data, key }) =>
        events.dispatch({ name, data: data ?? {}, ...(key === undefined ? {} : { key }) }),
      Followed: () => counter.followed,
      Notify: ({ kind, title }) =>
        notifications.notify(new NewNotification({ kind, title: literal(title) })),
      Fetch: ({ url }) =>
        http.get(url).pipe(
          Effect.map((response) => response.status),
          Effect.mapError(() => new Refused({ message: TallyMessages.text("readFailed") })),
        ),
    })
  }),
)

/**
 * A test plugin of the core: the smallest one that keeps a store (one kind, one data source read
 * from a counter), records an event about its rows, tells the person, and brings its ticks to the
 * catalog as targets with a read and a write operation, so that the core's tests of the store, the
 * events, the notifications and the catalog need no product plugin.
 */
export default defineServerPlugin(Tally, {
  layer: Layer.merge(Handlers, TallyTargets).pipe(Layer.provideMerge(Counter.layer)),
  store: TALLY_STORE,
  events: [
    {
      name: "tick.added",
      label: TallyMessages.text("tickAddedEvent"),
      description: "The counter went up: a tick was added.",
      fields: { parity: "string" },
      required: ["parity"],
      entity: "tick",
    },
    {
      name: "tick.flipped",
      label: literal("Tick flipped"),
      description: "A tick's parity was flipped at the counter.",
      fields: { parity: "string" },
      required: ["parity"],
      entity: "tick",
    },
    {
      name: "reset",
      label: literal("Reset"),
      description: "The counter was set back to zero.",
    },
  ],
  notices: [
    {
      kind: "tickAdded",
      label: TallyMessages.text("tickAddedLabel"),
      help: TallyMessages.text("tickAddedHelp"),
      level: "info",
    },
    {
      kind: "digest",
      label: TallyMessages.text("digestLabel"),
      help: TallyMessages.text("digestHelp"),
      level: "info",
      defaultOn: false,
    },
  ],
})
