import {
  COLLISION_CLEARED_EVENT,
  COLLISION_EVENT_PATHS,
  COLLISION_STARTED_EVENT,
  type Collision,
  type EventData,
  plainLine,
  type RadarState,
} from "@daive/sdk/contracts"

/** How long a path is in an event's data, at most. */
const PATH_MAX = 200

/** An event of a collision, before it is recorded: one per collision, never one per side. */
export interface CollisionEvent {
  readonly name: typeof COLLISION_STARTED_EVENT | typeof COLLISION_CLEARED_EVENT
  /** `<id>@<since>:started` or `:cleared`: what records it once, whoever shows it again. */
  readonly key: string
  readonly data: EventData
  /** The collision the event is about. */
  readonly collision: Collision
}

/** What names a collision's occurrence: it ends and starts again with another `since`. */
export const occurrenceOf = (collision: Pick<Collision, "id" | "since">): string =>
  `${collision.id}@${collision.since}`

/** What both events say of a collision: references and counts, and at most 20 of its paths. */
const dataOf = (collision: Collision): EventData => ({
  collision: collision.id,
  workspace: collision.workspace,
  a: collision.a.sessions[0] ?? "",
  b: collision.b.sessions[0] ?? "",
  files: collision.files.length + collision.moreFiles,
  paths: collision.files
    .slice(0, COLLISION_EVENT_PATHS)
    .map((file) => plainLine(file.path, PATH_MAX)),
})

/** Whether a side of the collision is still a folder the radar watches. */
const isWatched = (state: RadarState, collision: Collision): boolean => {
  const folders = new Set(
    state.folders.filter((one) => one.workspace === collision.workspace).map((one) => one.folder),
  )
  return folders.has(collision.a.folder) && folders.has(collision.b.folder)
}

/**
 * What happened to the collisions between two states of the radar: `collisionStarted` for each one
 * that shows now and did not (the same `since` makes the same occurrence), `collisionCleared` for
 * each that showed and no longer does, with `gone` when a side has no folder watched any more
 * (its sessions went, the workspace is not watched) and `resolved` otherwise. `before` is `null`
 * for the first state: what shows then is told, and the key keeps a restart from telling it twice.
 * Pure.
 */
export const collisionEventsOf = (
  before: ReadonlyArray<Collision> | null,
  now: RadarState,
): ReadonlyArray<CollisionEvent> => {
  const was = new Map((before ?? []).map((one) => [occurrenceOf(one), one] as const))
  const is = new Map(now.collisions.map((one) => [occurrenceOf(one), one] as const))
  const cleared = [...was]
    .filter(([key]) => !is.has(key))
    .map(
      ([key, collision]): CollisionEvent => ({
        name: COLLISION_CLEARED_EVENT,
        key: `${key}:cleared`,
        data: { ...dataOf(collision), reason: isWatched(now, collision) ? "resolved" : "gone" },
        collision,
      }),
    )
  const started = [...is]
    .filter(([key]) => !was.has(key))
    .map(
      ([key, collision]): CollisionEvent => ({
        name: COLLISION_STARTED_EVENT,
        key: `${key}:started`,
        data: dataOf(collision),
        collision,
      }),
    )
  return [...cleared, ...started]
}
