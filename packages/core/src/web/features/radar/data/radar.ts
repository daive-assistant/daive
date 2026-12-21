import type { Collision, RadarState } from "@daive/sdk/contracts"
import { DaiveClient, heldSessionsAtom, reconnecting } from "@daive/sdk/web"
import { Effect, Option, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  type ChipView,
  type ClashMemory,
  chipOf,
  NO_MEMORY,
  rememberedWith,
  sameChip,
} from "../model/radarModel.ts"

/**
 * What the collision radar sees (`WatchRadar`): one subscription for the whole app, kept alive,
 * subscribed again when the connection comes back.
 */
export const radarAtom = DaiveClient.runtime
  .atom(
    reconnecting(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchRadar", undefined)
        }),
      ),
    ),
  )
  .pipe(Atom.keepAlive)

/** The radar's state once read; `null` before. */
const stateAtom = Atom.make((get): RadarState | null => {
  const result = get(radarAtom)
  return AsyncResult.isSuccess(result) ? result.value : null
})

/**
 * A session's chip: `undefined` while the radar is unread, `null` when it clashes with nothing.
 * The same chip is kept as long as it shows the same: a new `checkedAt` redraws no tile.
 */
export const chipAtom = Atom.family((session: string) =>
  Atom.make((get): ChipView | null | undefined => {
    const state = get(stateAtom)
    if (state === null) return undefined
    const next = chipOf(state, session)
    const before = get.self<ChipView | null | undefined>()
    return Option.isSome(before) && before.value !== undefined && sameChip(before.value, next)
      ? before.value
      : next
  }),
)

/** Which sessions clash, and when each one's last collision ended: "No longer clashes". */
export const clashMemoryAtom = Atom.make((get): ClashMemory => {
  const state = get(stateAtom)
  const before = Option.getOrElse(get.self<ClashMemory>(), () => NO_MEMORY)
  return state === null ? before : rememberedWith(before, state, Date.now())
}).pipe(Atom.keepAlive)

/** When the last collision of `session` ended, within the last minute; `null` otherwise. */
export const clashEndedAtom = Atom.family((session: string) =>
  Atom.make((get): number | null => get(clashMemoryAtom).ended.get(session) ?? null),
)

/** A collision by its id: `undefined` while the radar is unread, `null` once it is gone. */
export const collisionAtom = Atom.family((id: string) =>
  Atom.make((get): Collision | null | undefined => {
    const state = get(stateAtom)
    if (state === null) return undefined
    return state.collisions.find((collision) => collision.id === id) ?? null
  }),
)

const SEPARATOR = "\u0000"

/** The key of a side's sessions for `sideOutsideAtom`. */
export const sideKeyOf = (sessions: ReadonlyArray<string>) => sessions.join(SEPARATOR)

/**
 * Whether a session of a side, by `sideKeyOf`, read content from outside: a side is a folder, and
 * any of its sessions may have written the lines. `false` while the sessions are unread.
 */
export const sideOutsideAtom = Atom.family((key: string) =>
  Atom.make((get): boolean => {
    const held = get(heldSessionsAtom)
    if (!AsyncResult.isSuccess(held)) return false
    const ids = new Set(key.split(SEPARATOR))
    return held.value.some((session) => ids.has(session.id) && session.readOutside)
  }),
)

/** The key of the blocks of the collision `id` as `seen` shows it: a new `seen`, a new read. */
export const blocksKeyOf = (id: string, seen: string) => `${id}${SEPARATOR}${seen}`

/** The blocks' texts of a collision (`ListCollisionBlocks`), by `blocksKeyOf`: no git runs. */
export const blocksAtom = Atom.family((key: string) =>
  DaiveClient.query("ListCollisionBlocks", { id: key.slice(0, key.indexOf(SEPARATOR)) }),
)

/** Tell both (`TellCollision`). */
export const tellCollisionAtom = DaiveClient.mutation("TellCollision")

/** A workspace's radar policy changed (`UpdateWorkspace`): `Ignore this file`, and its undo. */
export const updateRadarPolicyAtom = DaiveClient.mutation("UpdateWorkspace")
