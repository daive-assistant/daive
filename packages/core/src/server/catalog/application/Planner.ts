import {
  type Issue,
  issueOf,
  type Launchable,
  LaunchMessages,
  type LaunchPlan,
  type LaunchRequest,
  launchableIn,
  type Need,
  type PlanInput,
  type PlanRun,
  plan,
  type ReadState,
  type TargetSnapshot,
} from "@daive/sdk/contracts"
import { Context, Effect, Layer, Option, Stream } from "effect"
import { Workspaces } from "../../workspaces/index.ts"
import { Catalog } from "./Catalog.ts"

/** A lazy field may need another read once it is known: at most this many rounds of reads. */
export const READ_ROUNDS = 3

/** How many targets are read again at once. */
const LOOKUP_CONCURRENCY = 4

/** The plan of a subject the catalog does not hold, or of a target gone: nothing launches. */
const refusedPlan = (needs: ReadonlyArray<Need>): LaunchPlan => ({
  role: null,
  inputs: [],
  placement: null,
  needs,
  reads: [],
  readsOutside: false,
  seen: null,
  request: null,
})

const issuesNeed = (issues: ReadonlyArray<Issue>): Need => ({ _tag: "Issues", issues })

/** A request planned on the server: the plan, and what it was planned from. */
export interface Prepared {
  readonly plan: LaunchPlan
  /** `null` when the subject is unknown. */
  readonly launchable: Launchable | null
  /** Its kind does not list it (`CatalogSnapshot.unlisted`): I alone launch it. */
  readonly unlisted: boolean
  /** The targets, read again. */
  readonly targets: ReadonlyArray<TargetSnapshot>
}

/**
 * The server side of the pure planner, used by the runs' launcher: finds the current definition,
 * reads every target again (a failure is a `TargetGone` need), performs the reads the plan asks for
 * (at most `READ_ROUNDS` rounds), then plans with the request's choices.
 */
export class Planner extends Context.Service<
  Planner,
  {
    /**
     * `launchable`, when given, is planned instead of the catalog's definition of the subject (the
     * definition a run kept). `runs`: for `Need.Busy`, the ancestors of a step, none for a root (the
     * runs context gives them: the catalog does not depend on the runs). Another family holding the
     * target is the queue's to tell, not a need. `here`: the place of the session it is launched
     * from (`hereOf`), for `Here` (the catalog does not depend on the sessions). `adopted`: the place
     * of the run a launch with `reuse` adopts (`adoptedPlaceOf`), where it then runs (the runs
     * context reads it and checks the run).
     */
    readonly prepare: (
      request: LaunchRequest,
      launchable?: Launchable,
      runs?: ReadonlyArray<PlanRun>,
      here?: PlanInput["here"],
      adopted?: PlanInput["adopted"],
    ) => Effect.Effect<Prepared>
    /** `prepare`'s plan. */
    readonly plan: (request: LaunchRequest) => Effect.Effect<LaunchPlan>
  }
>()("@daive/core/server/catalog/Planner") {
  static readonly layer = Layer.effect(
    Planner,
    Effect.gen(function* () {
      const catalog = yield* Catalog
      const workspaces = yield* Workspaces

      const prepare = Effect.fn("catalog.Planner.prepare")(function* (
        request: LaunchRequest,
        given?: Launchable,
        runs: ReadonlyArray<PlanRun> = [],
        here?: PlanInput["here"],
        adopted?: PlanInput["adopted"],
      ) {
        const snapshot = Option.getOrUndefined(yield* Stream.runHead(catalog.snapshot))
        const launchable =
          given ?? (snapshot === undefined ? null : launchableIn(snapshot, request.subject))
        if (snapshot === undefined || launchable === null) {
          return {
            plan: refusedPlan([issuesNeed([issueOf(LaunchMessages.text("unknownAction"))])]),
            launchable: null,
            unlisted: false,
            targets: [],
          } satisfies Prepared
        }
        const unlisted = snapshot.unlisted.includes(launchable)
        const lookups = yield* Effect.forEach(
          Object.values(request.targets).flat(),
          (ref) => Effect.map(catalog.lookup([ref]), ([found]) => found),
          { concurrency: LOOKUP_CONCURRENCY },
        )
        const gone = lookups.flatMap(
          (it): ReadonlyArray<Need> =>
            it?._tag === "Gone" ? [{ _tag: "TargetGone", target: it.ref, reason: it.reason }] : [],
        )
        const targets = lookups.flatMap((it) => (it?._tag === "Found" ? [it.snapshot] : []))
        if (gone.length > 0) {
          return { plan: refusedPlan(gone), launchable, unlisted, targets } satisfies Prepared
        }

        const known = yield* workspaces.list
        const input = (reads: Readonly<Record<string, ReadState>>): PlanInput => ({
          launchable,
          targets,
          kinds: snapshot.targetKinds,
          workspaces: known,
          reads,
          choices: { inputs: request.inputs, workspace: request.workspace },
          runs,
          ...(here === undefined ? {} : { here }),
          ...(adopted === undefined ? {} : { adopted }),
        })
        let reads: Record<string, ReadState> = {}
        let planned = plan(input(reads))
        for (let round = 1; round <= READ_ROUNDS && planned.reads.length > 0; round++) {
          const results = yield* catalog.reads(planned.reads)
          reads = { ...reads, ...Object.fromEntries(results.map((it) => [it.key, it.state])) }
          planned = plan(input(reads))
        }
        return { plan: planned, launchable, unlisted, targets } satisfies Prepared
      })

      return Planner.of({
        prepare,
        plan: Effect.fn("catalog.Planner.plan")((request: LaunchRequest) =>
          Effect.map(prepare(request), (it) => it.plan),
        ),
      })
    }),
  )
}
