import { ALONE_PER_DAY, Space, type SpaceAlone } from "@daive/sdk/contracts"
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

/**
 * `spaces.json` v2: my spaces, in my order. Personal: in the home, never in git. In v1 a space also
 * had `workspace`, where Buddy worked.
 */
export const SpacesFile = Schema.Struct({
  version: Schema.Literal(2),
  spaces: Schema.Array(KeptSpace),
})
export type SpacesFile = typeof SpacesFile.Type

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw)

/**
 * `spaces.json`, 1 → 2: a space loses `workspace`, and nothing else moves: Buddy's session, what I
 * let it start alone and what it started today stay as they were.
 */
export const spacesFileV1toV2 = (raw: unknown): unknown => {
  if (!isRecord(raw)) return raw
  const spaces = Array.isArray(raw.spaces)
    ? raw.spaces.map((space) => {
        if (!isRecord(space)) return space
        const { workspace: _workspace, ...rest } = space
        return rest
      })
    : raw.spaces
  return { ...raw, version: 2, spaces }
}

export const SPACES_FILE_SPEC = {
  schema: SpacesFile,
  version: 2,
  migrations: { 1: spacesFileV1toV2 },
  empty: { version: 2, spaces: [] } satisfies SpacesFile as SpacesFile,
} as const

/** What everyone reads of a kept space. */
export const spaceOf = ({ runs: _runs, started: _started, ...space }: KeptSpace): Space => space

export const newSpace = (
  id: string,
  now: number,
  draft: Pick<Space, "name" | "note" | "follows">,
  alone: ReadonlyArray<SpaceAlone> = [],
): KeptSpace => ({
  id,
  ...draft,
  buddy: null,
  awake: false,
  alone,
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
