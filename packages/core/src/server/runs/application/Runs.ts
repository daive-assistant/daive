import {
  type RanHere,
  Refused,
  type Run,
  type RunFilter,
  RunMessages,
  type RunSummary,
  type SessionTarget,
  type TargetRef,
  type TargetSummary,
  targetKey,
  summaryOf as targetSummaryOf,
  WORKTREE_KIND,
  worktreeId,
} from "@daive/sdk/contracts"
import { Sessions } from "@daive/sdk/server"
import { Context, Effect, Layer, Option, Stream, SubscriptionRef } from "effect"
import { Catalog, Links } from "../../catalog/index.ts"
import { forMeOf, listed, ranOn, summaryOf, targetRefsOf } from "../domain/runRecord.ts"
import { firstTargetsOf, sessionTargetsOf } from "../domain/sessionTargets.ts"
import { RunStore } from "./RunStore.ts"

/**
 * Reading runs and Dismiss: lists, one run, what ran on a target, what a session works on.
 * Starting, stopping, pausing, abandoning and resuming are the `Launcher`'s (Stop may run a kind's
 * cancel path).
 */
export class Runs extends Context.Service<
  Runs,
  {
    /** The runs that pass `filter`, newest first, at once and on every change. */
    readonly changes: (filter: RunFilter) => Stream.Stream<ReadonlyArray<RunSummary>>
    readonly get: (id: string) => Effect.Effect<Run, Refused>
    readonly watch: (id: string) => Stream.Stream<Run, Refused>
    readonly ranHere: (ref: TargetRef) => Effect.Effect<RanHere>
    /** What the session `id` works on, at once and on every change; none for one not held. */
    readonly sessionTargets: (id: string) => Stream.Stream<ReadonlyArray<SessionTarget>>
    readonly dismiss: (id: string) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/runs/Runs") {
  static readonly layer = Layer.effect(
    Runs,
    Effect.gen(function* () {
      const store = yield* RunStore
      const sessions = yield* Sessions
      const catalog = yield* Catalog
      const links = yield* Links

      const refused = (key: "notDismissable") =>
        Effect.fail(new Refused({ message: RunMessages.text(key) }))

      /** The branch of a target, from what is published, else read again. */
      const branchOf = (ref: TargetRef) =>
        Effect.gen(function* () {
          const held = yield* links.published(ref)
          if (held !== undefined) return held.branch
          const [found] = yield* catalog.lookup([ref])
          return found?._tag === "Found" ? found.snapshot.branch : null
        })

      /**
       * What the session works on now, each as its plugin publishes it (`null`: not published, read
       * from its source once the refs settle).
       */
      const sessionRefsOf = (run: string | null, worktree: TargetRef | null) =>
        Effect.gen(function* () {
          const held = run === null ? undefined : (yield* SubscriptionRef.get(store.runs)).get(run)
          const direct =
            held === undefined
              ? []
              : [...targetRefsOf(held), ...held.produced.map(({ kind, id }) => ({ kind, id }))]
          const first = firstTargetsOf(
            direct,
            worktree,
            worktree === null ? [] : yield* links.of(worktree),
          )
          const around = yield* Effect.forEach(first, ({ ref }) =>
            Effect.map(links.of(ref), (found) => [targetKey(ref), found] as const),
          )
          return yield* Effect.forEach(sessionTargetsOf(first, new Map(around)), (one) =>
            Effect.map(links.published(one.ref), (snapshot) => ({
              ...one,
              published: snapshot === undefined ? null : targetSummaryOf(snapshot),
            })),
          )
        })

      /** The targets not published, read from their sources; one gone is left out. */
      const summarised = (
        found: ReadonlyArray<{
          readonly ref: TargetRef
          readonly certainty: SessionTarget["certainty"]
          readonly published: TargetSummary | null
        }>,
      ) =>
        Effect.gen(function* () {
          const missing = found.filter((one) => one.published === null).map((one) => one.ref)
          const looked = missing.length === 0 ? [] : yield* catalog.lookup(missing)
          const read = new Map(
            looked.flatMap((one) =>
              one._tag === "Found"
                ? [[targetKey(one.snapshot.ref), targetSummaryOf(one.snapshot)] as const]
                : [],
            ),
          )
          return found.flatMap(({ ref, certainty, published }): ReadonlyArray<SessionTarget> => {
            const target = published ?? read.get(targetKey(ref))
            return target === undefined ? [] : [{ target, certainty }]
          })
        })

      return Runs.of({
        changes: (filter) =>
          SubscriptionRef.changes(store.runs).pipe(
            Stream.map((runs) => listed(runs.values(), filter)),
            Stream.changesWith(
              (a, b) =>
                a.length === b.length &&
                a.every((run, i) => run.id === b[i]?.id && run.updatedAt === b[i]?.updatedAt),
            ),
          ),

        get: Effect.fn("runs.Runs.get")(function* (id: string) {
          return yield* store.get(id)
        }),

        watch: (id) =>
          Stream.unwrap(
            Effect.map(store.get(id), () =>
              SubscriptionRef.changes(store.runs).pipe(
                Stream.map((runs) => runs.get(id)),
                Stream.filter((run): run is Run => run !== undefined),
                Stream.changesWith((a, b) => a === b),
              ),
            ),
          ),

        ranHere: Effect.fn("runs.Runs.ranHere")(function* (ref: TargetRef) {
          const runs = [...(yield* SubscriptionRef.get(store.runs)).values()]
            .filter((run) => ranOn(run, ref))
            .map(summaryOf)
            .sort((a, b) => b.createdAt - a.createdAt)
          const branch = yield* branchOf(ref)
          const held = new Set(runs.flatMap((run) => run.sessions))
          const guesses =
            branch === null
              ? []
              : (yield* sessions.list)
                  .filter(
                    (session) =>
                      session.worktree?.branch === branch &&
                      session.run === null &&
                      !held.has(session.id),
                  )
                  .map((session) => ({
                    session: session.id,
                    title: session.title,
                    branch,
                    updatedAt: session.updatedAt,
                  }))
          return { runs, guesses }
        }),

        sessionTargets: (id) =>
          Stream.unwrap(
            Effect.gen(function* () {
              const found = yield* Effect.option(sessions.get(id))
              if (Option.isNone(found)) return Stream.succeed([])
              const { run, workspace, worktree } = found.value
              const tree =
                workspace === null || worktree === null
                  ? null
                  : { kind: WORKTREE_KIND, id: worktreeId(workspace, worktree.branch) }
              // Its run's `produced` grows as it works; the links move with every publication.
              return Stream.merge(
                SubscriptionRef.changes(store.runs).pipe(
                  Stream.map((runs) => (run === null ? undefined : runs.get(run))),
                  Stream.changesWith((a, b) => a === b),
                ),
                links.changes,
              ).pipe(
                Stream.mapEffect(() => sessionRefsOf(run, tree)),
                Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
                Stream.mapEffect(summarised),
              )
            }),
          ),

        dismiss: Effect.fn("runs.Runs.dismiss")(function* (id: string) {
          const run = yield* store.get(id)
          if (run.status !== "failed" && run.status !== "interrupted") {
            return yield* refused("notDismissable")
          }
          yield* store.update(id, (current, now) => {
            const waitingForMe = forMeOf(current, current.status, current.waits, true)
            return current.waitingForMe === waitingForMe
              ? current
              : { ...current, waitingForMe, updatedAt: now }
          })
        }),
      })
    }),
  )
}
