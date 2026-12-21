import { Context, type Effect } from "effect"

/**
 * Whether the owner of a rule is here: the core always; a plugin while it is loaded and active. A
 * rule whose plugin is not here does not start (it stays saved, and starts again, as it was, once
 * its plugin is back). Its adapter is in `app/`, which sees the plugins; the triggers know nothing
 * of them.
 */
export class RuleOwners extends Context.Service<
  RuleOwners,
  {
    /** Whether `owner` is here now; while the plugins load at a start, it waits for them. */
    readonly here: (owner: string) => Effect.Effect<boolean>
  }
>()("@daive/core/server/triggers/RuleOwners") {}
