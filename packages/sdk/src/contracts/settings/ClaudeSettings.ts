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

/**
 * The name of an `env` variable whose value is a secret: never sent to the browser. The same rule
 * on both sides, so that the web knows which of the variables it adds it will not see again.
 */
export const isSecretEnvName = (name: string): boolean =>
  /KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|COOKIE|PRIVATE/i.test(name)
