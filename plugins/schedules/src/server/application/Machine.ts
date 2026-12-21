import { PluginFiles } from "@daive/sdk/server"
import { Context, Effect, Layer, Semaphore, type Stream, SubscriptionRef } from "effect"
import { type Here, MACHINE_FILE, MACHINE_FILE_NAME } from "../../shared/machine.ts"

/** What this machine knows of each schedule, by name. */
export type Known = Readonly<Record<string, Here>>

/**
 * What this machine knows of the schedules (`machine.json` of the plugin's data, never in git):
 * whether each is on here, since when it may ring, the folder picked here. Only this plugin writes
 * it, so it is read once and then kept in memory.
 */
export class Machine extends Context.Service<
  Machine,
  {
    readonly current: Effect.Effect<Known>
    /** What it knows, at once and on every change. */
    readonly changes: Stream.Stream<Known>
    readonly set: (name: string, here: Here) => Effect.Effect<void>
    /** Changes what it knows with `f`, written only when `f` gives something else. */
    readonly update: (f: (known: Known) => Known) => Effect.Effect<Known>
    readonly forget: (name: string) => Effect.Effect<void>
  }
>()("@daive/plugin-schedules/Machine") {
  static readonly layer = Layer.effect(
    Machine,
    Effect.gen(function* () {
      const files = yield* PluginFiles
      const file = yield* files.file(MACHINE_FILE_NAME, MACHINE_FILE)
      const state = yield* SubscriptionRef.make<Known>((yield* file.read).schedules)
      const lock = yield* Semaphore.make(1)

      const change = (f: (known: Known) => Known) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const before = yield* SubscriptionRef.get(state)
            const after = f(before)
            if (after === before) return before
            yield* file.write({ version: 1, schedules: after })
            yield* SubscriptionRef.set(state, after)
            return after
          }),
        )

      const set = Effect.fn("schedules.Machine.set")(function* (name: string, here: Here) {
        yield* change((known) => ({ ...known, [name]: here }))
      })

      const update = Effect.fn("schedules.Machine.update")(function* (f: (known: Known) => Known) {
        return yield* change(f)
      })

      const forget = Effect.fn("schedules.Machine.forget")(function* (name: string) {
        yield* change((known) => {
          if (!Object.hasOwn(known, name)) return known
          const { [name]: _, ...rest } = known
          return rest
        })
      })

      return Machine.of({
        current: SubscriptionRef.get(state),
        changes: SubscriptionRef.changes(state),
        set,
        update,
        forget,
      })
    }),
  )
}
