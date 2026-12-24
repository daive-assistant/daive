import { Refused } from "@daive/sdk/contracts"
import { Rules } from "@daive/sdk/server"
import { Effect } from "effect"
import { ScheduleMessages } from "../../messages.ts"
import { Machine } from "./Machine.ts"
import { ScheduleRules } from "./ScheduleRules.ts"
import { ScheduleStore } from "./ScheduleStore.ts"

/**
 * Deletes the schedule `name`: the file, then the rule, then this machine, so that a cut leaves a
 * schedule whose file is gone. `base`: the file as I read it (`null`: as it is now). `forget`: only
 * what this machine keeps of one whose file is gone already.
 */
export const makeRemoveSchedule = Effect.gen(function* () {
  const store = yield* ScheduleStore
  const machine = yield* Machine
  const scheduleRules = yield* ScheduleRules
  const rules = yield* Rules
  return ({
    name,
    base,
    forget,
  }: {
    readonly name: string
    readonly base: string | null
    readonly forget: boolean
  }) =>
    scheduleRules.exclusive(
      Effect.gen(function* () {
        const unknown = new Refused({ message: ScheduleMessages.text("refused.unknown", { name }) })
        const entry = (yield* scheduleRules.entries).find((one) => one.name === name)
        if (entry === undefined) return yield* unknown
        if (forget) {
          if (entry.state !== "gone") {
            return yield* new Refused({ message: ScheduleMessages.text("refused.changed") })
          }
        } else {
          if (entry.state === "gone") return yield* unknown
          yield* store.remove(name, base ?? entry.digest)
        }
        yield* rules.remove(name)
        yield* machine.forget(name)
      }),
    )
})
