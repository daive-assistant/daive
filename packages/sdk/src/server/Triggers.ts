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
 * Its run goes in the queue and keeps to the guardrails of Settings › Automations there, as a
 * rule's run that starts alone does: while automations are paused, or while what starts alone (the
 * rules' and every plugin's triggers') takes as many places as it may at once, it waits there,
 * never refused for it. Once this trigger launched as many runs today as one automation may, its
 * run waits for my go-ahead. A plugin's Resume of such a run (`Runs.resume`) is refused while
 * automations are paused or past the cap at once, with the reason.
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
