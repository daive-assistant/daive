import { Context, type Effect, type Stream } from "effect"
import type { Automations, Firing, Refused, Rule, RuleSpec } from "../contracts/index.ts"

/**
 * The plugin's standing rules, fired by the core's one engine: each launches an action when an
 * event happens, after my go-ahead. The core keeps them, fires each once per event and holds the
 * guardrails of Settings › Automations. A plugin's rule always asks first: it is saved in `queue`
 * whatever mode it gives, since "alone" is chosen by the person on a rule of their own, never by a
 * plugin. Each firing waits for my go-ahead, which launches it as a launch of mine. So
 * save a rule only for what the person saved themself in an editor of the plugin, never for what a
 * model proposes: a proposal stays the plugin's until they save it.
 *
 * What fires keeps a `Firing`: `launched` (its run), `queued` (a rule in `queue`, or one that could
 * not start alone: its `note` says why) or `skipped` (a guardrail, or the same action already on
 * the target). The Automations page shows every rule and what waits for me, the plugin's too; my
 * go-ahead launches the firing, as a launch of mine.
 */
export class Rules extends Context.Service<
  Rules,
  {
    /** Saves a rule: new, or over the one of the same id; in `queue`, whatever its `mode`. */
    readonly save: (rule: RuleSpec) => Effect.Effect<Rule, Refused>
    /** The plugin's rules become `rules` (each in `queue`): those not given are removed. */
    readonly replace: (
      rules: ReadonlyArray<RuleSpec>,
    ) => Effect.Effect<ReadonlyArray<Rule>, Refused>
    /** Removes the rule `id`; nothing when there is none. */
    readonly remove: (id: string) => Effect.Effect<void>
    /** The plugin's rules, as saved. */
    readonly list: Effect.Effect<ReadonlyArray<Rule>>
    /**
     * The plugin's firings that reached their status after `after` (a `settledAt`), the oldest
     * first, then each one as it settles: keep the last `settledAt` read to go on from there.
     */
    readonly follow: (after: number | null) => Stream.Stream<Firing>
    /**
     * The plugin's firings `ids` that still wait for my go-ahead no longer do: settled `skipped`,
     * their note saying I dismissed them. Call it when what offered them goes: I dismiss them,
     * delete their rule, or one of their events ran and the others are no longer to run. A firing
     * that no longer waits is left as it is.
     */
    readonly dismiss: (ids: ReadonlyArray<string>) => Effect.Effect<void>
    /** The guardrails of Settings › Automations, at once and on every change. */
    readonly guardrails: Stream.Stream<Automations>
  }
>()("@daive/sdk/server/Rules") {}
