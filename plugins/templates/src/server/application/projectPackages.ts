import { Effect, FileSystem, Option, Path, Schema } from "effect"
import { sha256 } from "./folder.ts"

const Dependencies = Schema.fromJsonString(
  Schema.Struct({ dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)) }),
)
const decodeDependencies = Schema.decodeUnknownOption(Dependencies)

/** What npm and pnpm write of what they installed: it changes with any package, however deep. */
const INSTALLED = [".package-lock.json", ".pnpm/lock.yaml"] as const

/** The packages of a project its templates may import. */
export interface ProjectPackages {
  /** The project's `package.json`, there or not: where they are found from. */
  readonly project: string
  /** Those its `dependencies` list, installed or not. */
  readonly names: ReadonlyArray<string>
  /** The digest of what is installed of them: another version, or one that was missing, moves it. */
  readonly digest: string
}

/**
 * The packages the project in `folder` lists, read again each time: I install one while Daive
 * runs. Daive's own are left out: a template has `@daive/templates`. None without a `package.json`
 * that reads.
 */
export const projectPackages = Effect.fnUntraced(function* (folder: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const textOf = (file: string) =>
    fs.readFileString(file).pipe(Effect.orElseSucceed((): string | null => null))
  const project = path.join(folder, "package.json")
  const read = decodeDependencies(yield* textOf(project))
  const names = Object.keys(Option.isSome(read) ? (read.value.dependencies ?? {}) : {})
    .filter((name) => !name.startsWith("@daive/"))
    .toSorted()
  const none: ProjectPackages = { project, names, digest: "" }
  if (names.length === 0) return none
  /** The folder `name` is installed in, links followed: of the project, or of one above it. */
  const placeOf = (name: string, from: string): Effect.Effect<string | null> =>
    fs.realPath(path.join(from, "node_modules", name)).pipe(
      Effect.catch(() => {
        const above = path.dirname(from)
        return above === from ? Effect.succeed(null) : placeOf(name, above)
      }),
    )
  const installed = yield* Effect.forEach(names, (name) =>
    Effect.gen(function* () {
      const place = yield* placeOf(name, folder)
      return [name, place, place === null ? null : yield* textOf(path.join(place, "package.json"))]
    }),
  )
  const locks = yield* Effect.forEach(INSTALLED, (file) =>
    textOf(path.join(folder, "node_modules", file)),
  )
  const found: ProjectPackages = {
    project,
    names,
    digest: sha256(JSON.stringify([installed, locks])),
  }
  return found
})
