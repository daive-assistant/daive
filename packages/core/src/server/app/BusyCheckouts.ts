import { isRunUnderWay, isUnderWay, type Run, type Session } from "@daive/sdk/contracts"
import { Effect, Layer, Option, Ref, SubscriptionRef } from "effect"
import { RunStore } from "../runs/index.ts"
import { HeldSessions } from "../sessions/index.ts"
import { BusyCheckouts } from "../workspaces/index.ts"

/** Whether `path` is `session`'s folder or its worktree, whatever it does. */
export const holdsIn = (session: Session, path: string): boolean =>
  session.cwd === path || session.worktree?.path === path

/** Whether `session` works in `path` now: its folder or its worktree, under way or open. */
export const worksIn = (session: Session, path: string): boolean =>
  holdsIn(session, path) && (isUnderWay(session.status) || session.live)

/**
 * Whether the run works in `path` now: placed there, and queued, preparing, running or waiting;
 * never the run `exceptRun`, the one being placed there.
 */
export const runWorksIn = (
  run: Pick<Run, "id" | "status" | "placement">,
  path: string,
  exceptRun: string | null = null,
): boolean => run.id !== exceptRun && isRunUnderWay(run.status) && run.placement.path === path

/**
 * The adapter of `BusyCheckouts`, which reads the sessions and the runs. Workspaces sit below sessions in the
 * composition, so `BusyCheckoutsLive` gives the port with an empty holder and `FillBusyCheckouts`,
 * above the sessions, fills it once they exist: before then no folder is busy, as no session runs.
 */
export class BusyCheckoutsHolder {
  readonly sessions = Ref.makeUnsafe<Option.Option<HeldSessions["Service"]>>(Option.none())
  /** The runs sit above the sessions: filled once they exist, by `FillBusyRuns`. */
  readonly runs = Ref.makeUnsafe<Option.Option<RunStore["Service"]>>(Option.none())
}

export const BusyCheckoutsLive = (holder: BusyCheckoutsHolder) =>
  Layer.succeed(
    BusyCheckouts,
    BusyCheckouts.of({
      busy: Effect.fn("app.BusyCheckouts.busy")(function* (
        path: string,
        exceptRun: string | null = null,
      ) {
        const found = yield* Ref.get(holder.sessions)
        if (Option.isNone(found)) return false
        const all = yield* found.value.list
        if (all.some((session) => worksIn(session, path))) return true
        // A run working in the folder, a session's own included: its worktree is not removed.
        const store = yield* Ref.get(holder.runs)
        if (Option.isNone(store)) return false
        const runs = yield* SubscriptionRef.get(store.value.runs)
        return [...runs.values()].some((run) => runWorksIn(run, path, exceptRun))
      }),
      held: Effect.fn("app.BusyCheckouts.held")(function* (path: string, except: string | null) {
        const found = yield* Ref.get(holder.sessions)
        if (Option.isNone(found)) return false
        const all = yield* found.value.list
        return all.some((session) => session.id !== except && holdsIn(session, path))
      }),
    }),
  )

export const FillBusyCheckouts = (holder: BusyCheckoutsHolder) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      yield* Ref.set(holder.sessions, Option.some(yield* HeldSessions))
    }),
  )

/** Fills the runs of the holder once the run store exists: until then no run holds a folder. */
export const FillBusyRuns = (holder: BusyCheckoutsHolder) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      yield* Ref.set(holder.runs, Option.some(yield* RunStore))
    }),
  )
