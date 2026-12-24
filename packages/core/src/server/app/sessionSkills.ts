import type * as Sdk from "@daive/sdk/server"
import { Effect, type FileSystem, Option, type Path, Schema } from "effect"
import type { ToolRegistry } from "../sessions/index.ts"

/** What the facade of a plugin needs: its folder, and the registry the sessions read. */
export interface SessionSkillsDeps {
  /** The plugin's own directory (`PluginContext.directory`). */
  readonly directory: string
  readonly fs: FileSystem.FileSystem
  readonly path: Path.Path
  readonly registry: Pick<ToolRegistry["Service"], "registerClaudePlugin">
}

/** What Claude Code needs of a plugin folder to load it: its name. */
const decodeClaudeManifest = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ name: Schema.NonEmptyString })),
)

/**
 * The SDK's `SessionSkills` of the plugin `id`: its Claude Code plugin folder given to the
 * sessions, by its real path, once it is inside the plugin's directory and holds a manifest.
 */
export const sessionSkillsOf = (
  id: string,
  { directory, fs, path, registry }: SessionSkillsDeps,
): Sdk.SessionSkills["Service"] => ({
  register: Effect.fn("app.SessionSkills.register")(function* (folder: string) {
    const bug = (why: string) =>
      Effect.die(new Error(`${id} gives sessions the skills of "${folder}", ${why}`))
    // Links followed: what is checked is what Claude Code reads.
    const own = yield* Effect.orDie(fs.realPath(directory))
    const asked = path.resolve(own, folder)
    const real = yield* Effect.orElseSucceed(fs.realPath(asked), () => asked)
    const inside = path.relative(own, real)
    if (inside === ".." || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) {
      return yield* bug("which is outside its own folder.")
    }
    const manifest = yield* fs
      .readFileString(path.join(real, ".claude-plugin", "plugin.json"))
      .pipe(Effect.flatMap(decodeClaudeManifest), Effect.option)
    if (Option.isNone(manifest)) {
      return yield* bug(
        "which is not a Claude Code plugin folder: it needs .claude-plugin/plugin.json, with a name.",
      )
    }
    yield* registry.registerClaudePlugin(id, real)
  }),
})
