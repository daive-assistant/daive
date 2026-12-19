import { aloneSightOf, launchableIn, type Rule, seenOf } from "@daive/sdk/contracts"
import { Effect, Option, Schedule, Stream } from "effect"
import { Catalog } from "../src/server/catalog/index.ts"
import { Rules } from "../src/server/triggers/index.ts"

/**
 * Keeps a rule of `rule`'s owner and id, let start alone on what its action is now, as the engine
 * keeps every rule it launches: a rule's run that leaves alone is judged again on the rule kept
 * (`AloneStill`). It fires on an event nothing records, so that what the test launches by hand
 * (`Launcher.launchByRule`) is all it starts. `rule` comes back, for the launch.
 */
export const keptAlone = (rule: Rule) =>
  Effect.gen(function* () {
    const rules = yield* Rules
    const catalog = yield* Catalog
    yield* Effect.orDie(rules.save(rule.owner, { ...rule, on: ["test.never-recorded"] }))
    // The kind's definitions come in a moment: its action once the catalog has it.
    const action = yield* Stream.runHead(catalog.snapshot).pipe(
      Effect.map((held) => (Option.isNone(held) ? null : launchableIn(held.value, rule.subject))),
      Effect.flatMap((found) =>
        found === null ? Effect.fail("not yet" as const) : Effect.succeed(found),
      ),
      Effect.retry({ schedule: Schedule.spaced("10 millis"), times: 300 }),
      Effect.orDie,
    )
    const saved = (yield* rules.list).find((one) => one.owner === rule.owner && one.id === rule.id)
    const sight = saved === undefined ? null : aloneSightOf(saved, action)
    if (sight === null) return yield* Effect.die(new Error(`no rule ${rule.owner}/${rule.id}`))
    yield* Effect.orDie(rules.allow(rule.owner, rule.id, seenOf(sight)))
    return rule
  })
