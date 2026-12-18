import { Context, type Effect } from "effect"
import type { LaunchRefused, Run, Subject, TargetRef, Value } from "../contracts/index.ts"

/** What a plugin launches alone: an action, on targets, with no dialog. */
export interface TriggerLaunch {
  /**
   * The trigger's id in the plugin: recorded as `LaunchedBy.Trigger { trigger }` under
   * `<plugin>/<trigger>`. The core adds the plugin's id, never the plugin.
   */
  readonly trigger: string
  readonly subject: Subject
  /** The targets it works on, as the `target` role of the launch. */
  readonly targets: ReadonlyArray<TargetRef>
  /** Values by input name; the others come from the targets and the defaults, as in a dialog. */
  readonly inputs?: Readonly<Record<string, Value>>
}

/**
 * The one launch path, as a plugin takes it alone: planned on the server with no dialog, launched
 * with `LaunchedBy.Trigger` and nobody behind it (`Grant.behind: "nobody"`): the core refuses
 * every write of its sessions toward the outside, before any preview, and opens them in my default
 * permission mode at most, whatever mode its kind asks for. A write of its own body (a function it
 * calls, `RunScope.call`) asks me instead: the run waits for my yes, unless the action is one I
 * approved for that write. A plan that needs something only the person can give (a workspace to
 * pick, an input to type, a target busy with the same exclusive action) fails with its needs
 * (`LaunchRefused`): the plugin then asks the person, who launches through the launch dialog, as
 * any launch of theirs.
 *
 * It keeps to the guardrails of Settings › Automations, as a rule that starts alone does: while
 * automations are paused, once this trigger launched as many runs today as one automation may, or
 * while as many runs launched alone (the rules' and every plugin's triggers') are under way as may
 * be at once, it fails with no needs and the reason (`LaunchRefused.message`). Nothing is kept for
 * later: the plugin tries again, or tells the person. A plugin's Resume of such a run
 * (`Runs.resume`) keeps to the pause and the cap at once too.
 *
 * What the person asked to happen on an event is a rule (`Rules`), not this: a firing they gave
 * their go-ahead to launches as their own launch does.
 */
export class Triggers extends Context.Service<
  Triggers,
  {
    readonly launch: (launch: TriggerLaunch) => Effect.Effect<Run, LaunchRefused>
  }
>()("@daive/sdk/server/Triggers") {}
