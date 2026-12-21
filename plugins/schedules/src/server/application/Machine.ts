import { fingerprint, type Value } from "@daive/sdk/contracts"
import { PluginFiles } from "@daive/sdk/server"
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Schema,
  Semaphore,
  type Stream,
  SubscriptionRef,
} from "effect"
import { type Here, MACHINE_FILE, MACHINE_FILE_NAME, MachineFile } from "../../shared/machine.ts"

/** How often its file is looked at for a write by another hand. */
const LOOK_EVERY = "1 second"

const decodeMachine = Schema.decodeUnknownEffect(Schema.fromJsonString(MachineFile))

/** What this machine knows of each schedule, by name. */
export type Known = Readonly<Record<string, Here>>

/**
 * What this machine knows of the schedules (`machine.json` of the plugin's data, never in git):
 * whether each is on here, since when it may ring, the folder picked here. Read when the layer is
 * built, then kept in memory, and read again when the file changes on disk by another hand than
 * the plugin's: a sandbox's seed writes it once the plugin runs, and a file put back from a copy
 * is taken as it is. A file that does not read as a version this plugin knows is left aside.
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
      const fs = yield* FileSystem.FileSystem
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

      // Written by another hand: taken, and written back through the plugin's file so that both agree.
      const readAgain = lock.withPermits(1)(
        Effect.gen(function* () {
          const text = yield* fs.readFileString(file.path)
          const read = yield* decodeMachine(text)
          const before = yield* SubscriptionRef.get(state)
          if (fingerprint(read.schedules as Value) === fingerprint(before as Value)) return
          yield* file.write(read)
          yield* SubscriptionRef.set(state, read.schedules)
        }).pipe(Effect.ignore),
      )
      // Looked at every second: read again when its time or its size moved. A watcher would miss
      // a file written between the first look and its start, and a write it saw half done.
      const seen = yield* SubscriptionRef.make<string | null>(null)
      const lookAgain = Effect.gen(function* () {
        const info = yield* fs.stat(file.path)
        const mark = `${info.mtime.pipe(
          Option.map((at) => at.getTime()),
          Option.getOrElse(() => 0),
        )}:${info.size}`
        if (mark === (yield* SubscriptionRef.get(seen))) return
        yield* SubscriptionRef.set(seen, mark)
        yield* readAgain
      }).pipe(Effect.ignore)
      yield* Effect.forever(Effect.andThen(lookAgain, Effect.sleep(LOOK_EVERY))).pipe(
        Effect.forkScoped,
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
