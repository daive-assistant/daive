import { Schema } from "effect"

/** A JSON object: the root of Claude Code's `settings.json`. */
export const ClaudeSettingsDocument = Schema.Record(Schema.String, Schema.Json)
export type ClaudeSettingsDocument = typeof ClaudeSettingsDocument.Type

/**
 * What Settings › Claude shows of the person's Claude Code `settings.json` (the "user" level,
 * `$CLAUDE_CONFIG_DIR/settings.json` or `~/.claude/settings.json`), which every session of Daive
 * loads as the CLI does. The values of `env` whose name looks secret never leave the server: the
 * document comes without them, their names in `hidden`.
 */
export const ClaudeSettingsState = Schema.Union([
  /** No file yet: the first save creates it. */
  Schema.TaggedStruct("Missing", {}),
  Schema.TaggedStruct("Present", {
    /** The file, without the hidden values of `env`. */
    document: ClaudeSettingsDocument,
    /** The names in `env` whose values stay on the server, in the file's order. */
    hidden: Schema.Array(Schema.String),
    /** What a save must name: the file changed since when it no longer matches. */
    revision: Schema.String,
  }),
  /**
   * A file that is not a JSON object. Its text is never sent (it may hold a secret): the person
   * fixes it in an editor. `line` is where it fails to parse, from 1, when known.
   */
  Schema.TaggedStruct("Broken", {
    line: Schema.NullOr(Schema.Int),
    notObject: Schema.Boolean,
  }),
])
export type ClaudeSettingsState = typeof ClaudeSettingsState.Type

export const ClaudeSettingsView = Schema.Struct({
  /** The file's absolute path. */
  path: Schema.String,
  state: ClaudeSettingsState,
})
export type ClaudeSettingsView = typeof ClaudeSettingsView.Type

/**
 * A change of the file: top-level keys replaced (`null` removes one), or the whole document from
 * the JSON editor. Either way the hidden values of `env` are kept unless `secrets` names them.
 */
export const ClaudeSettingsChange = Schema.Union([
  Schema.TaggedStruct("Patch", { patch: ClaudeSettingsDocument }),
  Schema.TaggedStruct("Replace", { document: ClaudeSettingsDocument }),
])
export type ClaudeSettingsChange = typeof ClaudeSettingsChange.Type

/** Words of a variable's name that say its value is a secret, whole and singular. */
const SECRET_WORDS: ReadonlySet<string> = new Set([
  "KEY",
  "APIKEY",
  "TOKEN",
  "SECRET",
  "PASSWORD",
  "PASSWD",
  "CREDENTIAL",
  "CREDENTIALS",
  "AUTH",
  "COOKIE",
  "PRIVATE",
])

/** Last words of a variable's name that say its value is a count, a time or a switch. */
const SETTING_ENDS: ReadonlySet<string> = new Set([
  "MS",
  "SECONDS",
  "MINUTES",
  "TTL",
  "TIMEOUT",
  "COUNT",
  "LIMIT",
  "SIZE",
  "ENABLED",
  "DISABLED",
])

/**
 * The name of an `env` variable whose value is a secret: never sent to the browser. One of its
 * words (between `_`, or at a change of case) is a secret's (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`,
 * `apiKey`), unless the name ends in a unit or a switch (`CLAUDE_CODE_API_KEY_HELPER_TTL_MS`). A
 * plural is no secret's (`MAX_THINKING_TOKENS`). The same rule on both sides, so that the web knows
 * which of the variables it adds it will not see again.
 */
export const isSecretEnvName = (name: string): boolean => {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toUpperCase()
    .split(/[_\-.]+/)
    .filter((word) => word !== "")
  const last = words.at(-1)
  if (last === undefined || SETTING_ENDS.has(last)) return false
  return words.some((word) => SECRET_WORDS.has(word))
}
