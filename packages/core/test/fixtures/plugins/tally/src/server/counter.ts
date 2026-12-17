import { entityRefOf, literal, NewNotification } from "@daive/sdk/contracts"
import { defineStore, Events, Journal, Notifications, SourceFailed, Store } from "@daive/sdk/server"
import { Context, Effect, Layer, Stream } from "effect"
import { TallyMessages } from "../messages.ts"

const ID = "tally"

/** The one instance of its data source. */
const INSTANCE = "all"

/** What it keeps: the ticks of a counter, each odd or even. */
export const TALLY_STORE = defineStore({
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
 * unless the read is the first of its instance; each flipped one is recorded.
 */
export class Counter extends Context.Service<
  Counter,
  {
    readonly bump: Effect.Effect<number>
    /** Flips the parity of the tick `id`, by the plugin itself (`own`) or by someone else. */
    readonly flip: (id: number, own: boolean) => Effect.Effect<void>
    readonly setBroken: (broken: boolean) => Effect.Effect<void>
    /** The parity of the tick `id` at the counter now, whatever the store last read. */
    readonly parity: (id: number) => Effect.Effect<string>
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
      /** The ticks whose parity was flipped at the source. */
      const flipped = new Set<number>()
      const parityOf = (id: number) => ((id % 2 === 0) !== flipped.has(id) ? "even" : "odd")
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
                      data: { parity: parityOf(index + 1) },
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
              ).pipe(
                // A flip is recorded whoever made it: the core marks the plugin's own.
                Effect.andThen(
                  Effect.forEach(
                    kinds.tick?.changed ?? [],
                    ({ after }) =>
                      journal.append({
                        name: "tick.flipped",
                        entity: entityRefOf(ID, "tick", after.id),
                        data: { parity: String(after.data.parity) },
                      }),
                    { discard: true },
                  ),
                ),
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
        flip: (id, own) => {
          const flip = Effect.sync(() => {
            if (!flipped.delete(id)) flipped.add(id)
          })
          return own ? source.writing("tick", id, flip) : flip
        },
        setBroken: (value) =>
          Effect.sync(() => {
            broken = value
          }),
        followed: Effect.sync(() => [...followed]),
        parity: (id) => Effect.sync(() => parityOf(id)),
      })
    }),
  )
}
