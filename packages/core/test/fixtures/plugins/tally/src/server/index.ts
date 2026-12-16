import { entityRefOf, literal, NewNotification, Refused } from "@daive/sdk/contracts"
import {
  defineServerPlugin,
  defineStore,
  Events,
  Journal,
  Notifications,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Stream } from "effect"
import { HttpClient } from "effect/http"
import { TallyMessages } from "../messages.ts"
import { TallyRpcs } from "../shared/rpcs.ts"

const ID = "tally"

/** The one instance of its data source. */
const INSTANCE = "all"

/** What it keeps: the ticks of a counter, each odd or even. */
const TALLY_STORE = defineStore({
  kinds: {
    tick: { id: "number", fields: { parity: "string" }, indexes: ["parity"] },
  },
  sources: {
    ticks: { label: TallyMessages.text("sourceLabel"), kinds: ["tick"] },
  },
})

/**
 * The counter, which stands for an outside service: it goes up when a test says so, and the store
 * sees it at its next read. Each new tick is recorded in the journal and told to the person,
 * unless the read is the first of its instance.
 */
class Counter extends Context.Service<
  Counter,
  {
    readonly bump: Effect.Effect<number>
    readonly setBroken: (broken: boolean) => Effect.Effect<void>
    /** The names of the events its listener read, in order. */
    readonly followed: Effect.Effect<ReadonlyArray<string>>
  }
>()("tally/Counter") {
  static readonly layer = Layer.effect(
    Counter,
    Effect.gen(function* () {
      const store = yield* Store
      const journal = yield* Journal
      const notifications = yield* Notifications
      const events = yield* Events
      let count = 0
      let broken = false
      const followed: Array<string> = []

      const source = yield* store.source<Record<string, never>>("ticks", {
        read: () =>
          Effect.suspend(() =>
            broken
              ? Effect.fail(
                  new SourceFailed({
                    message: TallyMessages.text("readFailed"),
                    transport: false,
                  }),
                )
              : Effect.succeed({
                  full: true,
                  rows: {
                    tick: Array.from({ length: count }, (_, index) => ({
                      id: index + 1,
                      data: { parity: (index + 1) % 2 === 0 ? "even" : "odd" },
                    })),
                  },
                }),
          ),
        applied: ({ first, kinds }) =>
          first
            ? Effect.void
            : Effect.forEach(
                kinds.tick?.added ?? [],
                (row) =>
                  Effect.gen(function* () {
                    const entity = entityRefOf(ID, "tick", row.id)
                    yield* journal.append({
                      name: "tick.added",
                      entity,
                      data: { parity: String(row.data.parity) },
                      key: String(row.id),
                    })
                    yield* Effect.ignore(
                      notifications.notify(
                        new NewNotification({
                          kind: "tickAdded",
                          title: literal(`Tick ${row.id}`),
                          href: `/p/${ID}`,
                          key: `tick:${row.id}`,
                          entity,
                        }),
                      ),
                    )
                  }),
                { discard: true },
              ),
      })
      yield* source.open(INSTANCE, {})

      yield* Effect.forkScoped(
        Stream.runForEach(events.follow(null), (event) =>
          Effect.sync(() => {
            followed.push(event.name)
          }),
        ),
      )

      return Counter.of({
        bump: Effect.sync(() => ++count),
        setBroken: (value) =>
          Effect.sync(() => {
            broken = value
          }),
        followed: Effect.sync(() => [...followed]),
      })
    }),
  )
}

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
 * from a counter), records an event about its rows and tells the person, so that the core's tests
 * of the store, the events and the notifications need no product plugin.
 */
export default defineServerPlugin({
  rpcs: TallyRpcs,
  layer: Handlers.pipe(Layer.provideMerge(Counter.layer)),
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
