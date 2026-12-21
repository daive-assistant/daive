import { ruleKeyOf } from "@daive/sdk/contracts"
import { Effect, Layer, Stream, SubscriptionRef } from "effect"
import { RunStore } from "../../runs/index.ts"
import {
  AUTOMATION_DRY_RUNS_KIND,
  dryRunsChanges,
  dryRunsNoticeKey,
  dryRunsNoticeOf,
} from "../domain/notices.ts"
import { dryRunsDue, dryRunsOfRule, nameOf, unseenDryRuns } from "../domain/rules.ts"
import { AutomationNotices } from "../ports/AutomationNotices.ts"
import { Rules } from "./Rules.ts"

/**
 * A rule that starts as a dry run and made `DRY_RUNS_BEFORE_REVIEW` dry runs I have not looked at
 * stops, and tells me once (`automation.dryRuns`, one notice per rule), at the moment it stops;
 * the notice is read once I looked at them, it went live or it is gone. What stood when the core
 * started is the base: nothing is told for it.
 */
export const DryRunNoticesLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const rules = yield* Rules
    const store = yield* RunStore
    const notices = yield* AutomationNotices
    let due: ReadonlySet<string> | null = null
    yield* Effect.forkScoped(
      Stream.runForEach(
        Stream.zipLatest(rules.changes, SubscriptionRef.changes(store.runs)),
        ([all, runs]) =>
          Effect.gen(function* () {
            const now = new Map(
              all.flatMap((rule) => {
                const shadow = rule.shadow ?? null
                if (shadow === null) return []
                const key = ruleKeyOf(rule)
                const count = unseenDryRuns(dryRunsOfRule(runs.values(), key), shadow.seenAt)
                return [[key, { due: dryRunsDue(count), name: nameOf(rule), count }] as const]
              }),
            )
            const moved = dryRunsChanges(due, now)
            due = moved.due
            yield* Effect.forEach(
              moved.told,
              ({ rule, name, count }) => notices.notify(dryRunsNoticeOf(rule, name, count)),
              { discard: true },
            )
            yield* Effect.forEach(
              moved.ended,
              (rule) => notices.ended(dryRunsNoticeKey(rule), AUTOMATION_DRY_RUNS_KIND),
              { discard: true },
            )
          }),
      ),
    )
  }),
)
