import { isBuddy, type Session } from "@daive/sdk/contracts"
import { Effect, Layer, Option, Ref } from "effect"
import { SessionReads } from "../sessions/index.ts"
import { Spaces } from "../spaces/index.ts"

/**
 * The adapter of the sessions' port `SessionReads`: Buddy reads the workspaces its space touches
 * now. The spaces sit above the sessions in the composition, so `SessionReadsLive` gives the port
 * with an empty holder and `FillSessionReads`, above the spaces, fills it: before then a Buddy
 * reads its own folder alone, and edits nothing already.
 */
export class SessionReadsHolder {
  readonly spaces = Ref.makeUnsafe<Option.Option<Spaces["Service"]>>(Option.none())
}

export const SessionReadsLive = (holder: SessionReadsHolder) =>
  Layer.succeed(
    SessionReads,
    SessionReads.of({
      foldersOf: Effect.fn("app.SessionReads.foldersOf")(function* (session: Session) {
        if (!isBuddy(session)) return null
        const spaces = yield* Ref.get(holder.spaces)
        return Option.isNone(spaces) ? [] : yield* spaces.value.foldersOf(session)
      }),
    }),
  )

export const FillSessionReads = (holder: SessionReadsHolder) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      yield* Ref.set(holder.spaces, Option.some(yield* Spaces))
    }),
  )
