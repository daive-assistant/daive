import { launchableIn, subjectKey, targetKey, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { Effect, Layer, Option, Stream } from "effect"
import { Catalog, Links } from "../catalog/index.ts"
import { LaunchAlone } from "../runs/index.ts"
import { readMembers, SpaceStore } from "../spaces/index.ts"

/**
 * The runs' port `LaunchAlone`, wired on my spaces: Buddy launches an action alone in its space
 * when I let it for that action as it is now (its digest), on targets the space holds, within the
 * runs I give it a day. In a session that read text from outside, only with no input of its own:
 * what someone wrote may have dictated it. Anything else asks me.
 */
export const LaunchAloneLive = Layer.effect(
  LaunchAlone,
  Effect.gen(function* () {
    const spaces = yield* SpaceStore
    const catalog = yield* Catalog
    const links = yield* Links
    return LaunchAlone.of({
      take: Effect.fn("app.LaunchAlone.take")(function* (session, draft) {
        const space = (yield* spaces.list).find((one) => one.buddy === session.id)
        if (space === undefined || space.parked || session.grant.shadow) return false
        const allowed = space.alone.find(
          (one) => subjectKey(one.subject) === subjectKey(draft.subject),
        )
        if (allowed === undefined) return false
        if (draft.outside && Object.keys(draft.asked.inputs).length > 0) return false
        const snapshot = Option.getOrUndefined(yield* Stream.runHead(catalog.snapshot))
        if (snapshot === undefined) return false
        const action = launchableIn(snapshot, draft.subject)
        if (action === null || action.digest !== allowed.digest || action.issues.length > 0) {
          return false
        }
        const { targets } = yield* readMembers(links, snapshot, space.follows)
        const held = new Set(targets.map(({ target }) => targetKey(target.ref)))
        const inside = draft.asked.targets.every(
          (ref) =>
            held.has(targetKey(ref)) || (ref.kind === WORKSPACE_KIND && ref.id === space.workspace),
        )
        return inside ? yield* spaces.start(space.id, draft.planned.length) : false
      }),
    })
  }),
)
