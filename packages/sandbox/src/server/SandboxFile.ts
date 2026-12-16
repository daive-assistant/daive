import { join } from "node:path"
import { SANDBOX_MARKER_FILE } from "@daive/core/composition"
import { Effect, FileSystem, Schema } from "effect"
import { SEED_PROFILES } from "./SandboxOptions.ts"

/**
 * What marks a folder as a sandbox's home, and what it was seeded with: `<home>/sandbox.json` v2.
 * The real entry refuses a home that holds it (`checkNotSandboxHome`), so that a made-up world
 * never becomes someone's Daive. A home that was seeded is not seeded again. v1 was the mark
 * alone: the project it was made for.
 */
export const SANDBOX_FILE = SANDBOX_MARKER_FILE

export const SandboxFile = Schema.Struct({
  version: Schema.Literal(2),
  /** The project the home was made for, as its folder. */
  project: Schema.NullOr(Schema.String),
  /** The seed's name (`empty`, `ready`, or a seed of the project); `null` until seeded. */
  seed: Schema.NullOr(Schema.String),
  /** The seed's base; `null` until it is seeded. */
  profile: Schema.NullOr(Schema.Literals(SEED_PROFILES)),
  /** The plugins whose sandbox entries seeded it. */
  plugins: Schema.Array(Schema.String),
  /** Epoch milliseconds. */
  seededAt: Schema.NullOr(Schema.Number),
})
export type SandboxFile = typeof SandboxFile.Type

const EMPTY: SandboxFile = {
  version: 2,
  project: null,
  seed: null,
  profile: null,
  plugins: [],
  seededAt: null,
}

export const SANDBOX_FILE_SPEC = {
  schema: SandboxFile,
  version: 2,
  migrations: {
    1: (raw: unknown) => {
      const v1 = raw as { readonly project?: unknown }
      return { ...EMPTY, project: typeof v1.project === "string" ? v1.project : null }
    },
  },
  empty: EMPTY,
} as const

/** Whether the raw text of a `sandbox.json` says its home was seeded. Pure. */
export const seededIn = (text: string): boolean => {
  try {
    const raw: unknown = JSON.parse(text)
    return (
      typeof raw === "object" &&
      raw !== null &&
      typeof (raw as { readonly profile?: unknown }).profile === "string"
    )
  } catch {
    return false
  }
}

/** Whether the home `directory` was seeded already. */
export const isSeeded = (directory: string): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const text = yield* Effect.option(fs.readFileString(join(directory, SANDBOX_FILE)))
    return text._tag === "Some" && seededIn(text.value)
  })

/**
 * Marks the home `directory` as a sandbox's, for `project`, before anything else is written there:
 * a home that holds the mark already keeps what it says.
 */
export const markHome = (
  directory: string,
  project: string,
): Effect.Effect<void, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const file = join(directory, SANDBOX_FILE)
    if (yield* Effect.orElseSucceed(fs.exists(file), () => false)) return
    const text = Schema.encodeSync(Schema.fromJsonString(SandboxFile))({ ...EMPTY, project })
    yield* Effect.orDie(fs.writeFileString(file, `${text}\n`))
  })
