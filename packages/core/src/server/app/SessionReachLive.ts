import { isBuddy, isDave, type Session } from "@daive/sdk/contracts"
import { Effect, Layer, Option, Ref } from "effect"
import { CraftRegistry } from "../dave/index.ts"
import { type Reach, SessionReach } from "../sessions/index.ts"
import { Spaces } from "../spaces/index.ts"

/**
 * The adapter of the sessions' port `SessionReach`. Buddy reads the workspaces its space touches
 * now: the spaces sit above the sessions in the composition, so `SessionReachLive` gives the port
 * with an empty holder and `FillSessionReach`, above the spaces, fills it: before then a Buddy
 * reads its own folder alone, and edits nothing already. Dave reads and writes the folders of what
 * I make with the plugins there are now (`CraftRegistry`); once it read a text written outside, its
 * edits ask me again, as those of any session.
 */
export class SessionReachHolder {
  readonly spaces = Ref.makeUnsafe<Option.Option<Spaces["Service"]>>(Option.none())
}

export const SessionReachLive = (holder: SessionReachHolder) =>
  Layer.effect(
    SessionReach,
    Effect.gen(function* () {
      const crafts = yield* CraftRegistry
      return SessionReach.of({
        of: Effect.fn("app.SessionReach.of")(function* (session: Session) {
          if (isBuddy(session)) {
            const spaces = yield* Ref.get(holder.spaces)
            const reads = Option.isNone(spaces) ? [] : yield* spaces.value.foldersOf(session)
            return { reads, edits: null, tools: [] } satisfies Reach
          }
          if (isDave(session)) {
            const all = yield* crafts.list
            const folders = [
              ...new Set(all.flatMap((one) => ("folder" in one ? [one.folder] : []))),
            ]
            return {
              reads: folders,
              edits: session.readOutside ? [] : folders,
              tools: all.flatMap((one) => one.tools ?? []),
            } satisfies Reach
          }
          return null
        }),
      })
    }),
  )

export const FillSessionReach = (holder: SessionReachHolder) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      yield* Ref.set(holder.spaces, Option.some(yield* Spaces))
    }),
  )
