import type { CatalogSnapshot, Launchable, Subject } from "@daive/sdk/contracts"
import { Context, type Effect, type Stream } from "effect"

/**
 * The actions as the catalog holds them now: what a rule would start alone is judged on the
 * action of this moment (its digest), never on one remembered. Its adapter is in `app/`, which
 * sees the catalog; the triggers know nothing of it.
 */
export class ActionsNow extends Context.Service<
  ActionsNow,
  {
    /** The action `subject`, listed or not; `null` when the catalog does not have it now. */
    readonly get: (subject: Subject) => Effect.Effect<Launchable | null>
    /** The catalog, at once and on every change. */
    readonly changes: Stream.Stream<CatalogSnapshot>
  }
>()("@daive/core/server/triggers/ActionsNow") {}
