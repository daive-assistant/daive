import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { Value } from "../values/Value.ts"
import { ClaudeSettingsChange, ClaudeSettingsView } from "./ClaudeSettings.ts"
import { CheckResult, PluginSettingsState, Preferences, SecretStatus } from "./Settings.ts"

/** Preferences, plugins' settings and secrets, Claude Code's user settings. */
export class SettingsRpcs extends RpcGroup.make(
  Rpc.make("WatchPreferences", { success: Preferences, stream: true }),
  /** A partial change of the preferences (top-level keys replaced). */
  Rpc.make("SetPreferences", {
    payload: { patch: Schema.Record(Schema.String, Value) },
    success: Preferences,
    error: Refused,
  }),
  /** One state per active plugin that declares settings. */
  Rpc.make("WatchPluginSettings", { success: Schema.Array(PluginSettingsState), stream: true }),
  Rpc.make("SetPluginSettings", {
    payload: { plugin: Schema.String, values: Schema.Record(Schema.String, Value) },
    success: PluginSettingsState,
    error: Refused,
  }),
  /** Write-only. `null` clears it. Decoded as `Redacted` on the server from the start. */
  Rpc.make("SetPluginSecret", {
    payload: {
      plugin: Schema.String,
      name: Schema.String,
      value: Schema.NullOr(Schema.RedactedFromValue(Schema.String)),
    },
    success: SecretStatus,
    error: Refused,
  }),
  /** Runs the plugin's "Test connection" on the saved values (the web saves first). */
  Rpc.make("CheckPluginSettings", {
    payload: { plugin: Schema.String },
    success: CheckResult,
    error: Refused,
  }),
  /** Claude Code's user `settings.json`, without its secrets, at once and on every change. */
  Rpc.make("WatchClaudeSettings", { success: ClaudeSettingsView, stream: true }),
  /**
   * Writes it. `revision` is the one the change was made on (`null`: there was no file); refused
   * when the file changed since, or does not parse. `secrets` sets (`null` removes) variables of
   * `env` whose values stay on the server; decoded as `Redacted` from the start.
   */
  Rpc.make("SetClaudeSettings", {
    payload: {
      revision: Schema.NullOr(Schema.String),
      change: ClaudeSettingsChange,
      secrets: Schema.Record(Schema.String, Schema.NullOr(Schema.RedactedFromValue(Schema.String))),
    },
    success: ClaudeSettingsView,
    error: Refused,
  }),
) {}
