import { type RuleStanding, ruleKeyOf } from "@daive/sdk/contracts"
import { Effect, Layer, Stream } from "effect"
import {
  AUTOMATION_CHANGED_KIND,
  changedNoticeKey,
  changedNoticeOf,
  standingChanges,
} from "../domain/notices.ts"
import { AutomationNotices } from "../ports/AutomationNotices.ts"
import { Rules } from "./Rules.ts"

/**
 * A rule I let start alone that no longer does, told at the moment it changes
 * (`automation.changed`, one notice per rule), and read once it starts alone again or asks me
 * first. What each rule stood at when the core started is the base: nothing is told for it.
 */
export const StandingNoticesLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const rules = yield* Rules
    const notices = yield* AutomationNotices
    let told: ReadonlyMap<string, RuleStanding> = new Map()
    yield* Effect.forkScoped(
      Stream.runForEach(rules.view, (view) =>
        Effect.gen(function* () {
          const now = new Map(
            view.rules.map((rule) => [
              ruleKeyOf(rule),
              { standing: rule.standing, name: rule.name.trim() === "" ? rule.id : rule.name },
            ]),
          )
          const moved = standingChanges(told, now)
          told = moved.told
          yield* Effect.forEach(
            moved.changed,
            ([rule, name]) => notices.notify(changedNoticeOf(rule, name)),
            { discard: true },
          )
          yield* Effect.forEach(
            moved.ended,
            (rule) => notices.ended(changedNoticeKey(rule), AUTOMATION_CHANGED_KIND),
            { discard: true },
          )
        }),
      ),
    )
  }),
)
