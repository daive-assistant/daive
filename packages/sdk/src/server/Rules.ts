import { Context, type Effect, type Stream } from "effect"
import type { Automations, Firing, Refused, Rule, RuleSpec } from "../contracts/index.ts"

/**
 * The plugin's standing rules, fired by the core's one engine: each launches an action when an
 * event happens, after my go-ahead. The core keeps them, fires each once per event and holds the
 * guardrails of Settings › Automations. A plugin's rule asks first: "alone" is never the plugin's
 * to say. Only I let a rule start alone, through the core (`AllowAlone`, the `<AloneSwitch>` of
 * `@daive/sdk/web` a plugin may put in its page), and my yes holds for what I saw: when the plugin
 * saves the rule again with another action, inputs, events, conditions or workspace, it asks me
 * again by itself. Saving it again as it was keeps my yes; removing it loses it. Each firing that
 * waits for my go-ahead launches, on it, as a launch of mine. A new rule may also start as a dry run
 * (`RuleSpec.start: "shadow"`, read when it is created only): it then starts on its own, its writes
 * held and shown, never sent, until I let it go live (`GoLiveDialog`, `DryRunsTab`); saving it again
 * never changes how it starts. So save a rule only for what the
 * person saved themself in an editor of the plugin, never for what a model proposes: a proposal
 * stays the plugin's until they save it.
 *
 * A rule whose events come in bursts gathers them (`RuleSpec.gather`): one firing for the burst, with
 * the last event, never lost to a run already there; `perDay` is a cap of the day of its own. Both
 * are part of what I saw. A rule that starts often, and whose page says what came of it, is `quiet`:
 * its runs that end well tell nothing; those that wait for me or fail still do.
 *
 * What fires keeps a `Firing`: `launched`, its run in the queue (`mode: "ask"` when it waits for my
 * go-ahead there, its `note` saying why), or `skipped` (a guardrail, the same action already on the
 * target, or a plan that needs me: its `note` says which). The queue shows what waits for me, the
 * plugin's too; my go-ahead makes the run mine. A rule removed cancels the runs it left there.
 */
export class Rules extends Context.Service<
  Rules,
  {
    /**
     * Saves a rule: new (a dry run when `start` says so), or over the one of the same id; my yes to
     * its starting alone, and whether it is a dry run, are kept.
     */
    readonly save: (rule: RuleSpec) => Effect.Effect<Rule, Refused>
    /** The plugin's rules become `rules`, my yes kept on each: those not given are removed. */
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
     * The runs `runIds` (a firing's `run`) that the plugin's rules launched and that still wait in
     * the queue are cancelled, saying their automation withdrew them. Call it when what they were
     * for goes: one of their events ran and the others are no longer to run. Refused, nothing
     * cancelled, when one of them is not a queued run of the plugin's rules.
     */
    readonly withdraw: (runIds: ReadonlyArray<string>) => Effect.Effect<void, Refused>
    /** The guardrails of Settings › Automations, at once and on every change. */
    readonly guardrails: Stream.Stream<Automations>
  }
>()("@daive/sdk/server/Rules") {}
