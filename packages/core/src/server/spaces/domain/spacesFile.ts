import { ALONE_PER_DAY, Space } from "@daive/sdk/contracts"
import { Schema } from "effect"

export const SPACES_FILE_NAME = "spaces.json"

/** The runs launched from a space that it remembers: the oldest go first. */
export const KEPT_RUNS = 200

/** A day, for what Buddy starts alone. */
export const DAY_MS = 24 * 3_600_000

/** A space as its file holds it: what everyone reads of it, and what only the server needs. */
export const KeptSpace = Schema.Struct({
  ...Space.fields,
  /** The runs launched from it, whatever they work on. */
  runs: Schema.Array(Schema.String),
  /** When Buddy started runs alone, one entry per run, those of the last day. */
  started: Schema.Array(Schema.Number),
})
export type KeptSpace = typeof KeptSpace.Type

/** `spaces.json` v1: my spaces, in my order. Personal: in the home, never in git. */
export const SpacesFile = Schema.Struct({
  version: Schema.Literal(1),
  spaces: Schema.Array(KeptSpace),
})
export type SpacesFile = typeof SpacesFile.Type

export const SPACES_FILE_SPEC = {
  schema: SpacesFile,
  version: 1,
  empty: { version: 1, spaces: [] } satisfies SpacesFile as SpacesFile,
} as const

/** What everyone reads of a kept space. */
export const spaceOf = ({ runs: _runs, started: _started, ...space }: KeptSpace): Space => space

export const newSpace = (
  id: string,
  now: number,
  draft: Pick<Space, "name" | "note" | "follows" | "workspace">,
): KeptSpace => ({
  id,
  ...draft,
  buddy: null,
  awake: false,
  alone: [],
  alonePerDay: ALONE_PER_DAY,
  parked: false,
  createdAt: now,
  runs: [],
  started: [],
})

/** The runs Buddy started alone in the day before `now`. */
export const startedSince = (space: Pick<KeptSpace, "started">, now: number) =>
  space.started.filter((at) => now - at < DAY_MS)

/**
 * `space` once Buddy started `count` runs alone at `now`; `null` when its day has no room for them
 * all: none starts, and it asks.
 */
export const withStarted = (space: KeptSpace, count: number, now: number): KeptSpace | null => {
  const started = startedSince(space, now)
  return started.length + count > space.alonePerDay
    ? null
    : { ...space, started: [...started, ...Array.from({ length: count }, () => now)] }
}
