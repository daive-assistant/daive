import { Clock, Context, Deferred, Effect, Layer, Stream, SubscriptionRef } from "effect"

/** What runs of a plugin's code now: a run's body, or a call of one of its tools or functions. */
export interface Busy {
  readonly kind: "run" | "call"
  /** What the person knows it by: the run's action, the tool's or the function's name. */
  readonly label: string
  /** When it began. */
  readonly since: number
  /** The page that shows it, when one does. */
  readonly href: string | null
}

/** How long what reads the registries as a whole waits for a swap to end before it goes on. */
export const SETTLE_MS = 5_000

/** The owner of what the core runs itself: never gated. */
const CORE = "core"

interface Entry {
  readonly key: symbol
  readonly busy: Busy
}

interface GateState {
  /** What runs of each plugin's code now. */
  readonly running: ReadonlyMap<string, ReadonlyArray<Entry>>
  /** The plugins being swapped, each with what opens it again. */
  readonly closed: ReadonlyMap<string, Deferred.Deferred<void>>
}

/** What `close` gives. */
type Closing =
  | { readonly _tag: "Closed" }
  | { readonly _tag: "Busy"; readonly busy: ReadonlyArray<Busy> }

const busyOf = (state: GateState, owner: string): ReadonlyArray<Busy> =>
  (state.running.get(owner) ?? []).map((entry) => entry.busy)

/**
 * The gate a plugin's code is called through while it may be swapped for a new version (`Plugins.
 * reload`): a run's body of one of its kinds, a call of one of its tools or functions. A swap
 * closes the plugin's gate only when nothing of it runs, so that no old code runs on a closed
 * scope; what then calls it waits, and takes the new code once the gate opens again. Nothing can
 * block: `close` closes nothing while something runs, so the calls a counted body makes pass.
 */
export class PluginGate extends Context.Service<
  PluginGate,
  {
    /**
     * `effect` as a call into `owner`'s code ("core" is never gated): waits while `owner` swaps,
     * counted until it ends.
     */
    readonly within: <A, E, R>(
      owner: string,
      busy: Omit<Busy, "since">,
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E, R>
    /**
     * Closed when nothing of `owner` runs (then `within` waits until `reopen`); else what runs,
     * and it stays open. Atomic with `within`.
     */
    readonly close: (owner: string) => Effect.Effect<Closing>
    readonly reopen: (owner: string) => Effect.Effect<void>
    /** What of `owner` runs, at once and then on every change. */
    readonly busy: (owner: string) => Stream.Stream<ReadonlyArray<Busy>>
    /** The plugins closed now, being swapped: at once and then on every change. */
    readonly closed: Stream.Stream<ReadonlySet<string>>
    /**
     * Waits until no plugin is closed, `SETTLE_MS` at most, then goes on: what reads the
     * registries as a whole (a launch, a process opened, a store read).
     */
    readonly settled: Effect.Effect<void>
    /** The plugin whose manifest lists the action kind `kind` (`actionKinds`); "core" when none. */
    readonly ownerOfKind: (kind: string) => string
  }
>()("@daive/core/server/platform/PluginGate") {
  /** A gate for the plugins whose manifests list the action kinds `kinds` (kind → plugin). */
  static readonly layer = (kinds: ReadonlyMap<string, string>): Layer.Layer<PluginGate> =>
    Layer.effect(
      PluginGate,
      Effect.gen(function* () {
        const state = yield* SubscriptionRef.make<GateState>({
          running: new Map(),
          closed: new Map(),
        })

        /** Counts `busy` as running in `owner`, once its gate is open: the key that ends it. */
        const enter = (
          owner: string,
          busy: Omit<Busy, "since">,
          restore: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>,
        ) =>
          Effect.gen(function* () {
            for (;;) {
              const since = yield* Clock.currentTimeMillis
              const key = Symbol(owner)
              const shut = yield* SubscriptionRef.modify(state, (current) => {
                const gate = current.closed.get(owner)
                if (gate !== undefined) return [gate, current] as const
                const running = new Map(current.running)
                running.set(owner, [
                  ...(running.get(owner) ?? []),
                  { key, busy: { ...busy, since } },
                ])
                return [null, { ...current, running }] as const
              })
              if (shut === null) return key
              yield* restore(Deferred.await(shut))
            }
          })

        const leave = (owner: string, key: symbol) =>
          SubscriptionRef.update(state, (current) => {
            const left = (current.running.get(owner) ?? []).filter((entry) => entry.key !== key)
            const running = new Map(current.running)
            if (left.length === 0) running.delete(owner)
            else running.set(owner, left)
            return { ...current, running }
          })

        return PluginGate.of({
          within: <A, E, R>(
            owner: string,
            busy: Omit<Busy, "since">,
            effect: Effect.Effect<A, E, R>,
          ): Effect.Effect<A, E, R> =>
            owner === CORE
              ? effect
              : Effect.uninterruptibleMask((restore) =>
                  Effect.gen(function* () {
                    const key = yield* enter(owner, busy, restore)
                    return yield* restore(effect).pipe(Effect.ensuring(leave(owner, key)))
                  }),
                ),
          close: Effect.fn("platform.PluginGate.close")(function* (owner: string) {
            const gate = yield* Deferred.make<void>()
            return yield* SubscriptionRef.modify(
              state,
              (current): readonly [Closing, GateState] => {
                const busy = busyOf(current, owner)
                if (busy.length > 0) return [{ _tag: "Busy", busy }, current]
                if (current.closed.has(owner)) return [{ _tag: "Closed" }, current]
                const closed = new Map(current.closed)
                closed.set(owner, gate)
                return [{ _tag: "Closed" }, { ...current, closed }]
              },
            )
          }),
          reopen: Effect.fn("platform.PluginGate.reopen")(function* (owner: string) {
            const gate = yield* SubscriptionRef.modify(state, (current) => {
              const held = current.closed.get(owner)
              if (held === undefined) return [null, current] as const
              const closed = new Map(current.closed)
              closed.delete(owner)
              return [held, { ...current, closed }] as const
            })
            if (gate !== null) yield* Deferred.succeed(gate, undefined)
          }),
          busy: (owner) =>
            SubscriptionRef.changes(state).pipe(
              Stream.map((current) => busyOf(current, owner)),
              Stream.changesWith(
                (a, b) => a.length === b.length && a.every((one, i) => one === b[i]),
              ),
            ),
          closed: SubscriptionRef.changes(state).pipe(
            Stream.map((current): ReadonlySet<string> => new Set(current.closed.keys())),
            Stream.changesWith((a, b) => a.size === b.size && [...a].every((one) => b.has(one))),
          ),
          settled: Effect.gen(function* () {
            yield* SubscriptionRef.changes(state).pipe(
              Stream.filter((current) => current.closed.size === 0),
              Stream.runHead,
              Effect.timeoutOption(SETTLE_MS),
            )
          }).pipe(Effect.withSpan("platform.PluginGate.settled")),
          ownerOfKind: (kind) => kinds.get(kind) ?? CORE,
        })
      }),
    )
}
