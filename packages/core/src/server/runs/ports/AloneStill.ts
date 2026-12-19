import type { Text } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * The port through which the launcher asks, as a run a rule launched alone leaves the queue,
 * whether my yes to that rule still holds (S1): the run may have waited for hours behind the pause
 * or the places of what starts alone, while I asked it to ask first, turned it off, or its action
 * changed. Its adapter is in `app/` (`AloneStillLive`), on the triggers' rules and the actions of
 * now; `runs/` may not import `triggers/`.
 */
export class AloneStill extends Context.Service<
  AloneStill,
  {
    /**
     * Why the rule `rule` (`<owner>/<id>`, as `LaunchedBy.Rule` names it) may no longer start alone
     * now, its action as the catalog holds it now; `null` when my yes still holds.
     */
    readonly whyNot: (rule: string) => Effect.Effect<Text | null>
  }
>()("@daive/core/server/runs/AloneStill") {}
