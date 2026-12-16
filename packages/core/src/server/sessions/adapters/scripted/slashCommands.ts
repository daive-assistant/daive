import type { SessionSlashCommand } from "@daive/sdk/contracts"
import { Effect, type FileSystem, type Path } from "effect"
import { claudeFolderOf } from "../../domain/claudeFolder.ts"

/**
 * The slash commands the scripted Claude Code reports: the folders of
 * `<cwd>/.claude/skills` and of `<Claude folder>/skills` (its own environment's, `claudeFolderOf`)
 * that hold a `SKILL.md`, the project's first, each name once; then the skills of the Claude Code
 * plugin folders the session loads (`skills/<name>/SKILL.md`), as Claude Code names them:
 * `<plugin.json's name>:<skill>`. Enough of the frontmatter is read for a test: `description` and
 * `argument-hint` on one line each.
 */

/** Where Claude Code looks for a project's skills, from its folder. */
const PROJECT_FOLDER = ".claude/skills"

/** The value of `key` in a `SKILL.md`'s frontmatter, on one line, unquoted; `null` if absent. */
export const frontmatterValue = (text: string, key: string): string | null => {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/)
  if (lines[0]?.trim() !== "---") return null
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") return null
    const match = new RegExp(`^${key}:\\s*(.*)$`).exec(line)
    if (match === null) continue
    const value = (match[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2")
    return value === "" ? null : value
  }
  return null
}

const commandsIn = (fs: FileSystem.FileSystem, path: Path.Path, folder: string) =>
  Effect.gen(function* () {
    const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => []))
    const found: Array<SessionSlashCommand> = []
    for (const name of names.toSorted()) {
      const text = yield* fs
        .readFileString(path.join(folder, name, "SKILL.md"))
        .pipe(Effect.orElseSucceed(() => null))
      if (text === null) continue
      found.push({
        name,
        description: frontmatterValue(text, "description") ?? "",
        argumentHint: frontmatterValue(text, "argument-hint"),
        builtin: false,
      })
    }
    return found
  })

/**
 * The skills of a Claude Code plugin folder, under the name its `.claude-plugin/plugin.json` gives
 * (the folder's own name without one); none when that file is not there: Claude Code does not load
 * the folder.
 */
const pluginCommandsIn = (fs: FileSystem.FileSystem, path: Path.Path, folder: string) =>
  Effect.gen(function* () {
    const manifest = yield* fs
      .readFileString(path.join(folder, ".claude-plugin", "plugin.json"))
      .pipe(
        Effect.flatMap((text) => Effect.try((): unknown => JSON.parse(text))),
        Effect.orElseSucceed(() => null),
      )
    if (typeof manifest !== "object" || manifest === null) return []
    const named = (manifest as { readonly name?: unknown }).name
    const plugin = typeof named === "string" && named !== "" ? named : path.basename(folder)
    // A plugin's skills sit where a Claude folder's do: `skills/<name>/SKILL.md`.
    const skills = yield* commandsIn(fs, path, path.join(folder, path.basename(PROJECT_FOLDER)))
    return skills.map((skill) => ({ ...skill, name: `${plugin}:${skill.name}` }))
  })

/** What a scripted session in `cwd` reports, with Claude Code's own `/compact` first. */
export const scriptedSlashCommands = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  cwd: string,
  env: Readonly<Record<string, string | undefined>> | null,
  plugins: ReadonlyArray<string> = [],
): Effect.Effect<ReadonlyArray<SessionSlashCommand>> =>
  Effect.gen(function* () {
    const claudeFolder = env === null ? null : claudeFolderOf(env)
    const project = yield* commandsIn(fs, path, path.join(cwd, PROJECT_FOLDER))
    const personal =
      claudeFolder === null
        ? []
        : yield* commandsIn(fs, path, path.join(claudeFolder, path.basename(PROJECT_FOLDER)))
    const seen = new Set(project.map((one) => one.name))
    const fromPlugins = yield* Effect.forEach(plugins, (folder) =>
      pluginCommandsIn(fs, path, folder),
    )
    return [
      {
        name: "compact",
        description: "Compacts the conversation.",
        argumentHint: null,
        builtin: true,
      },
      ...project,
      ...personal.filter((one) => !seen.has(one.name)),
      ...fromPlugins.flat(),
    ]
  })
