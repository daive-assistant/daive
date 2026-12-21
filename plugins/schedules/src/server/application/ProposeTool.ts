import { whenWordsOf } from "@daive/sdk/contracts"
import { SessionTools } from "@daive/sdk/server"
import { Clock, Effect, Layer } from "effect"
import { ScheduleMessages } from "../../messages.ts"
import { SchedulesPlugin } from "../../shared/plugin.ts"
import { localZone } from "./zone.ts"

/** What Claude reads when its `when` says no moment: the examples a person is shown. */
export const WHEN_EXAMPLES =
  "When? Try “every weekday at 9”, “every 15 minutes” or “tomorrow at 14:00”."

/** What Claude reads when its proposal is shown: nothing more, the schedule is not made yet. */
export const SHOWN = "Shown to the person. It is not created yet."

/**
 * The tool `propose_schedule` of every session of mine: it creates nothing. Its `when` is read as
 * the schedules' page reads a sentence (`whenWordsOf`); one that says no moment gets the examples,
 * to say again. The person sees the schedule as a card (its next times, its replayed week) and
 * creates it, or opens it, from there; the answer tells Claude no more, and never the hours Daive
 * runs.
 */
export const ProposeTool = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* SessionTools
    yield* tools.register(SchedulesPlugin.tools.propose_schedule, {
      everywhere: true,
      label: ScheduleMessages.text("tool.proposeSchedule"),
      handler: ({ when }) =>
        Effect.gen(function* () {
          const read = whenWordsOf(when, yield* Clock.currentTimeMillis, yield* localZone)
          return read === null ? WHEN_EXAMPLES : SHOWN
        }),
    })
  }),
)
