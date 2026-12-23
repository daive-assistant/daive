import { entityRefOf, eventOwnerOf, literal, Refused } from "@daive/sdk/contracts"
import { defineServerPlugin, Events, Journal, Notifications, Store } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { HttpClient } from "effect/http"
import { TallyMessages } from "../messages.ts"
import { Tally } from "../shared/plugin.ts"
import { TallyRpcs } from "../shared/rpcs.ts"
import { Counter } from "./counter.ts"
import { TallyTargets } from "./targets.ts"

const ID = Tally.id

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
      History: ({ id, kind, ...options }) =>
        journal.of(entityRefOf(ID, kind ?? "tick", id), options),
      // The names come as the tests give them, declared or not: a reference made by hand, past
      // what the handle types, so that the core's own checks are what answers.
      Record: ({ name, id, kind, data, key }) =>
        journal.append(
          {
            _tag: "EventRef",
            plugin: ID,
            name: `${ID}.${name}`,
            entity: kind ?? "tick",
            notice: undefined,
          },
          { id, data: data ?? {}, ...(key === undefined ? {} : { key }) },
        ),
      Dispatch: ({ name, data, key }) =>
        events.dispatch(
          {
            _tag: "EventRef",
            plugin: eventOwnerOf(name),
            name,
            entity: undefined,
            notice: undefined,
          },
          { data: data ?? {}, ...(key === undefined ? {} : { key }) },
        ),
      Followed: () => counter.followed,
      Notify: ({ kind, title }) =>
        notifications.notify({ _tag: "NoticeRef", plugin: ID, kind }, { title: literal(title) }),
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
})
