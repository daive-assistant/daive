import { Context, type Effect, type Scope } from "effect"

/**
 * The skills a plugin gives every session: what Claude reads to know when to use its tools, and
 * how. They come as a Claude Code plugin folder of the plugin's own files:
 * `.claude-plugin/plugin.json`, whose `name` Claude Code puts before each skill
 * (`<name>:<skill>`), and `skills/<skill>/SKILL.md`.
 *
 * The folder is beside `src`, never in it (`claude/`), and listed in the `files` of the
 * `package.json`: an installed plugin holds what was compiled of `src`, and the folder where it was.
 */
export class SessionSkills extends Context.Service<
  SessionSkills,
  {
    /**
     * Gives sessions the skills of `folder`, relative to the plugin's own directory
     * (`PluginContext.directory`), until the scope closes, i.e. until the plugin is unloaded. A
     * session already open has them with its next process. An isolated session
     * (`SessionSpec.isolated`) and a dry run's have none. A folder outside the plugin's directory,
     * or one without its `plugin.json`, is a bug of the plugin: it fails its load, with why.
     */
    readonly register: (folder: string) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@daive/sdk/server/SessionSkills") {}
