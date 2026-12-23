import { CUSTOM_OWNER, type EventKind } from "@daive/sdk/contracts"
import { Context, Effect, Layer, type Scope, Stream, SubscriptionRef } from "effect"
import { declarationProblem } from "../domain/events.ts"

/** What each owner declared, while it is loaded. */
type Declared = ReadonlyArray<{
  readonly owner: string
  readonly kinds: ReadonlyArray<EventKind>
}>

const allOf = (declared: Declared): ReadonlyArray<EventKind> => declared.flatMap((one) => one.kinds)

/**
 * Every kind of event declared now, as `Events` checks what is recorded against: each plugin's
 * `events` while it is loaded (the app turns its declarations into kinds with `eventKindOf`), and
 * the events I write (`custom.*`), as their files say them now.
 */
export class EventKinds extends Context.Service<
  EventKinds,
  {
    /** `owner`'s kinds until the scope closes. A bad, foreign or repeated name dies: a bug of the owner. */
    readonly declare: (
      owner: string,
      kinds: ReadonlyArray<EventKind>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** The events I write, all of them, in place of those given before: their files changed. */
    readonly custom: (kinds: ReadonlyArray<EventKind>) => Effect.Effect<void>
    /** The kind named `name`, now; `null` when no one declares it. */
    readonly find: (name: string) => Effect.Effect<EventKind | null>
    /** Every kind, now, then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<EventKind>>
  }
>()("@daive/core/server/events/EventKinds") {
  static readonly layer = Layer.effect(
    EventKinds,
    Effect.gen(function* () {
      const held = yield* SubscriptionRef.make<Declared>([])

      const declare = Effect.fn("events.EventKinds.declare")(function* (
        owner: string,
        kinds: ReadonlyArray<EventKind>,
      ) {
        const problem = yield* SubscriptionRef.modify(held, (now) => {
          const found = now.some((one) => one.owner === owner)
            ? `${owner} declares its events twice.`
            : declarationProblem(owner, kinds)
          return found === null
            ? ([null, [...now, { owner, kinds }]] as const)
            : ([found, now] as const)
        })
        if (problem !== null) return yield* Effect.die(new Error(problem))
        yield* Effect.addFinalizer(() =>
          SubscriptionRef.update(held, (now) => now.filter((one) => one.owner !== owner)),
        )
      })

      const custom = Effect.fn("events.EventKinds.custom")(function* (
        kinds: ReadonlyArray<EventKind>,
      ) {
        yield* SubscriptionRef.update(held, (now) => [
          ...now.filter((one) => one.owner !== CUSTOM_OWNER),
          { owner: CUSTOM_OWNER, kinds },
        ])
      })

      const find = Effect.fn("events.EventKinds.find")(function* (name: string) {
        return allOf(yield* SubscriptionRef.get(held)).find((kind) => kind.name === name) ?? null
      })

      return EventKinds.of({
        declare,
        custom,
        find,
        changes: SubscriptionRef.changes(held).pipe(Stream.map(allOf)),
      })
    }),
  )
}
