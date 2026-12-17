import type { EntityRef } from "@daive/sdk/contracts"
import type { RowId } from "@daive/sdk/server"
import { Context, Effect } from "effect"

/** What the store says of the rows a plugin wrote itself, while it tells a read (`applied`). */
export interface AppliedOwnWrites {
  /** The plugin whose read is told. */
  readonly owner: string
  /** `Applied.mine`: whether the row `id` of its local `kind` is its own doing. */
  readonly mine: (kind: string, id: RowId) => boolean
}

/**
 * Set by the store around a reader's `applied`, and only there: what records an event about a
 * row of the plugin's store (`Journal.append`, `Events.dispatch`) reads it to mark the event as
 * Daive's own (`scope.byDaive`), so that the plugin need not remember to. `null` elsewhere.
 */
export const AppliedOwnWrites = Context.Reference<AppliedOwnWrites | null>(
  "@daive/core/server/store/AppliedOwnWrites",
  { defaultValue: () => null },
)

/**
 * Whether `entity`, an event's entity recorded by the plugin `owner`, is a row of its store that
 * it wrote itself, as the read it tells now says. False outside a reader's `applied`, for another
 * plugin's read, for no entity, and for a kind that is not `owner`'s (`<owner>.<kind>`).
 */
export const isOwnWrite = (owner: string, entity: EntityRef | undefined): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const applied = yield* AppliedOwnWrites
    if (applied === null || entity === undefined || applied.owner !== owner) return false
    const prefix = `${owner}.`
    if (!entity.kind.startsWith(prefix)) return false
    return applied.mine(entity.kind.slice(prefix.length), entity.id)
  })
