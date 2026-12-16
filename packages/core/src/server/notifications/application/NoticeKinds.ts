import type { NoticeKind, NoticeKindInfo } from "@daive/sdk/contracts"
import { Context, Effect, Layer, type Scope, type Stream, SubscriptionRef } from "effect"
import { declarationProblem } from "../domain/noticeKinds.ts"

/**
 * Every kind of notification a source sends, declared once: the core's at start, a plugin's from
 * its `notices` while it is loaded. `NotificationCenter` refuses a kind that is not here;
 * Settings › Notifications lists them.
 */
export class NoticeKinds extends Context.Service<
  NoticeKinds,
  {
    /** `owner`'s kinds until the scope closes. A bad or repeated name dies: a bug of the owner. */
    readonly declare: (
      owner: string,
      kinds: ReadonlyArray<NoticeKind>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** `kind` as `owner` declared it, now; `null` when it did not. */
    readonly find: (owner: string, kind: string) => Effect.Effect<NoticeKindInfo | null>
    /** Every declared kind, by source then in declaration order; now, then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<NoticeKindInfo>>
  }
>()("@daive/core/server/notifications/NoticeKinds") {
  static readonly layer = Layer.effect(
    NoticeKinds,
    Effect.gen(function* () {
      const declared = yield* SubscriptionRef.make<ReadonlyArray<NoticeKindInfo>>([])

      const declare = Effect.fn("notifications.NoticeKinds.declare")(function* (
        owner: string,
        kinds: ReadonlyArray<NoticeKind>,
      ) {
        const problem = yield* SubscriptionRef.modify(declared, (held) => {
          const found = declarationProblem(held, owner, kinds)
          return found === null
            ? ([null, [...held, ...kinds.map((kind) => ({ source: owner, ...kind }))]] as const)
            : ([found, held] as const)
        })
        if (problem !== null) return yield* Effect.die(new Error(problem))
        yield* Effect.addFinalizer(() =>
          SubscriptionRef.update(declared, (held) => held.filter((info) => info.source !== owner)),
        )
      })

      const find = Effect.fn("notifications.NoticeKinds.find")(function* (
        owner: string,
        kind: string,
      ) {
        const held = yield* SubscriptionRef.get(declared)
        return held.find((info) => info.source === owner && info.kind === kind) ?? null
      })

      return NoticeKinds.of({ declare, find, changes: SubscriptionRef.changes(declared) })
    }),
  )
}
