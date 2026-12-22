import type {
  EventDeclaration,
  NoticeKind,
  PluginManifest,
  Refused,
  SettingsField,
} from "@daive/sdk/contracts"
import type { StoreSpec } from "@daive/sdk/plugin"
import type { PluginEnv, Plugins } from "@daive/sdk/server"
import { Context, type Effect, type Scope } from "effect"
import type { PluginEntries } from "../../../project/index.ts"

/** A plugin the host runs: its manifest, where its files are, and what its project fixes of it. */
export interface PluginIdentity {
  readonly manifest: PluginManifest
  readonly directory: string
  /** The file of each part it has, as its source gives them. */
  readonly entries: PluginEntries
  /**
   * The values of its settings the project fixes (the options of its entry in `daive.config.ts`),
   * `{}` when it fixes none. Checked against its fields when it is loaded.
   */
  readonly options: Readonly<Record<string, unknown>>
}

/** What a plugin's server side declares as data, beside its layer (`defineServerPlugin`), checked. */
export interface PluginDeclarations {
  /** Its tab under Settings › Plugins. */
  readonly settings: ReadonlyArray<SettingsField>
  /** The kinds of notification it sends. */
  readonly notices: ReadonlyArray<NoticeKind>
  /** The kinds of event it records, by their local names. */
  readonly events: ReadonlyArray<EventDeclaration>
  /** Its store, `null` when it keeps none. */
  readonly store: StoreSpec | null
  /** The names of the tools its handle declares. */
  readonly tools: ReadonlyArray<string>
}

/**
 * What the core gives a plugin it loads. Its adapter lives in `app/`, which sees every context,
 * so that the plugins context depends on the platform alone. What it gives is bound to the
 * plugin's id and lasts until `scope` closes, with the app.
 */
export class PluginEnvFactory extends Context.Service<
  PluginEnvFactory,
  {
    /**
     * The services the plugin's layer is given, each bound to its id: all but `Plugins`, which
     * the host that loads the plugins adds, since the plugins' states are its own to give. What
     * the plugin declares (`declarations`) is put in place until `scope` closes; a refusal (the
     * project fixes a value the plugin's fields refuse, its store is not declared as one is) fails
     * its load with the refusal's message, and so does a declaration that is a bug of the plugin
     * (a name that is not one, an event about a kind its store does not declare).
     */
    readonly make: (
      plugin: PluginIdentity,
      scope: Scope.Scope,
      declarations: PluginDeclarations,
    ) => Effect.Effect<Context.Context<Exclude<PluginEnv, Plugins>>, Refused>
    /**
     * A plugin without a server side: what its project fixes of it is judged against no field
     * (any is unknown, a secret is refused), until `scope` closes. A refusal fails its load.
     */
    readonly declareWithoutServer: (
      plugin: PluginIdentity,
      scope: Scope.Scope,
    ) => Effect.Effect<void, Refused>
    /**
     * What of the store declaration `store` decides how its rows are kept, as the store judges
     * it (the text its fingerprint is made of): two equal ones keep the rows, two that differ
     * empty them. `null` for no store. Pure.
     */
    readonly storeFingerprintOf: (store: StoreSpec | null) => string | null
  }
>()("@daive/core/server/plugins/PluginEnvFactory") {}
