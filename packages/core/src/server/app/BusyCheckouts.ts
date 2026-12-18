import { isUnderWay, type Session } from "@daive/sdk/contracts"
import { Effect, Layer, Option, Ref } from "effect"
import { HeldSessions } from "../sessions/index.ts"
import { BusyCheckouts } from "../workspaces/index.ts"

/** Whether `path` is `session`'s folder or its worktree, whatever it does. */
export const holdsIn = (session: Session, path: string): boolean =>
  session.cwd === path || session.worktree?.path === path

/** Whether `session` works in `path` now: its folder or its worktree, under way or open. */
export const worksIn = (session: Session, path: string): boolean =>
  holdsIn(session, path) && (isUnderWay(session.status) || session.live)

/**
 * The adapter of `BusyCheckouts`, which reads the sessions. Workspaces sit below sessions in the
 * composition, so `BusyCheckoutsLive` gives the port with an empty holder and `FillBusyCheckouts`,
 * above the sessions, fills it once they exist: before then no folder is busy, as no session runs.
 */
export class BusyCheckoutsHolder {
  readonly sessions = Ref.makeUnsafe<Option.Option<HeldSessions["Service"]>>(Option.none())
}

export const BusyCheckoutsLive = (holder: BusyCheckoutsHolder) =>
  Layer.succeed(
    BusyCheckouts,
    BusyCheckouts.of({
      busy: Effect.fn("app.BusyCheckouts.busy")(function* (path: string) {
        const found = yield* Ref.get(holder.sessions)
        if (Option.isNone(found)) return false
        const all = yield* found.value.list
        return all.some((session) => worksIn(session, path))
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
