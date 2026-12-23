import { join, resolve } from "node:path"
import { PluginLoader, type PluginSource } from "@daive/core/composition"
import { isLiteral } from "@daive/sdk/i18n"
import type { SandboxPlugin } from "@daive/sdk/sandbox"
import { Effect, FileSystem, Predicate, Schema } from "effect"

/** Where a plugin's sandbox entry is, when its `package.json` does not say: the convention. */
export const SANDBOX_ENTRY = "src/sandbox/index.ts"

/** The subpath of a plugin's `exports` that names its sandbox entry. */
export const SANDBOX_EXPORT = "./sandbox"

/** A plugin's sandbox entry, loaded: its seed, cues and scripted conversations. */
export interface LoadedSandboxPlugin {
  readonly id: string
  readonly directory: string
  readonly entry: SandboxPlugin
  /** The plugins its manifest says it needs or uses, by id: their seeds are written before its own. */
  readonly after: ReadonlyArray<string>
}

/** A sandbox entry that cannot be read or loaded: the sandbox does not start without it. */
export class SandboxPluginFailed extends Schema.TaggedError<SandboxPluginFailed>()(
  "SandboxPluginFailed",
  { message: Schema.String },
) {}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isObject(value) && !Array.isArray(value)

/**
 * Where the `exports` of a package say its sandbox entry is, as written there: the file, or one
 * object of conditions whose `default` (else `import`) is; `undefined` when they name none, and
 * `null` when they name it in a form that is not a file of the package. Pure.
 */
export const exportedSandboxEntry = (exported: unknown): string | null | undefined => {
  if (!isRecord(exported)) return undefined
  const value = exported[SANDBOX_EXPORT]
  if (value === undefined) return undefined
  const target = isRecord(value) ? (value.default ?? value.import) : value
  return typeof target === "string" && target.startsWith("./") && !target.split("/").includes("..")
    ? target
    : null
}

/**
 * The sandbox entry of `source`, as its parts are found: what the `exports` of its `package.json`
 * name (`./sandbox`), or `src/sandbox/index.ts` for a plugin with no `exports`; `null` when it has
 * none.
 */
export const sandboxEntryOf = (
  source: PluginSource,
): Effect.Effect<string | null, SandboxPluginFailed, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const exists = (file: string) => Effect.orElseSucceed(fs.exists(file), () => false)
    const manifest = join(source.directory, "package.json")
    let target: string | undefined = SANDBOX_ENTRY
    if (yield* exists(manifest)) {
      const json = yield* fs.readFileString(manifest).pipe(
        Effect.flatMap((text) => Effect.try(() => JSON.parse(text) as unknown)),
        Effect.mapError(
          () =>
            new SandboxPluginFailed({
              message: `The package.json of ${source.id} cannot be read as JSON.`,
            }),
        ),
      )
      if (isRecord(json) && json.exports !== undefined) {
        const exported = exportedSandboxEntry(json.exports)
        if (exported === null) {
          return yield* new SandboxPluginFailed({
            message: `The "${SANDBOX_EXPORT}" of the package.json of ${source.id} is not a file of the package ("./…").`,
          })
        }
        target = exported
      }
    }
    if (target === undefined) return null
    const file = resolve(source.directory, target)
    return (yield* exists(file)) ? file : null
  })

/**
 * The sandbox entries of the plugins of `sources` that have one, loaded, in the order of `sources`:
 * every listed plugin is active, its sandbox entry with it.
 */
export const loadSandboxPlugins = (
  sources: ReadonlyArray<PluginSource>,
): Effect.Effect<
  ReadonlyArray<LoadedSandboxPlugin>,
  SandboxPluginFailed,
  PluginLoader | FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const loader = yield* PluginLoader
    const loaded: Array<LoadedSandboxPlugin> = []
    for (const source of sources) {
      const file = yield* sandboxEntryOf(source)
      if (file === null) continue
      const entry = yield* loader.load(file).pipe(
        Effect.mapError(
          (refused) =>
            new SandboxPluginFailed({
              message: `The sandbox entry of ${source.id} cannot be loaded: ${
                isLiteral(refused.message) ? refused.message.literal : refused.message.key
              }`,
            }),
        ),
      )
      if (!Predicate.isObject(entry)) {
        return yield* new SandboxPluginFailed({
          message: `The sandbox entry of ${source.id} exports no defineSandboxPlugin by default.`,
        })
      }
      const declared: unknown = (entry as { readonly id?: unknown }).id
      if (declared !== source.id) {
        return yield* new SandboxPluginFailed({
          message:
            typeof declared === "string"
              ? `The plugin ${source.id} cannot start: its sandbox side is declared for ${declared}; its manifest says ${source.id}.`
              : `The sandbox entry of ${source.id} exports no defineSandboxPlugin by default.`,
        })
      }
      loaded.push({
        id: source.id,
        directory: source.directory,
        entry: entry as unknown as SandboxPlugin,
        after: [...(source.manifest.dependencies ?? []), ...(source.manifest.uses ?? [])],
      })
    }
    return loaded
  })
