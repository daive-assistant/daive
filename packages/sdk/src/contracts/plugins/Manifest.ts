import { Schema } from "effect"

/** The file at the root of a plugin that describes it. */
export const MANIFEST_FILE = "daive-plugin.json"

/**
 * Where the parts of a plugin are by convention, relative to its folder: each is optional.
 * `messages` exports its catalogs (`export default [<Id>Messages, …]`), `keeper` the types of
 * bridge it brings to the vault: plain Node code, imported by the keeper's process alone.
 *
 * The server reads the parts from the `exports` of the plugin's `package.json` (`./server`,
 * `./web`, `./messages`, `./keeper`), which name these files in a checkout and what was compiled from them in
 * an installed package; it comes back to these paths for a folder with no `package.json` or no
 * `exports`.
 */
export const PLUGIN_ENTRIES = {
  server: "src/server/index.ts",
  web: "src/web/index.tsx",
  messages: "src/messages.ts",
  keeper: "src/runtime/keeper.ts",
} as const

/**
 * The ids no plugin may take: the namespaces of the catalogs the core registers itself (its own,
 * and the UI components'). A plugin's catalogs live under its id, so one of these would replace
 * the core's sentences.
 */
export const RESERVED_PLUGIN_IDS: ReadonlyArray<string> = ["core", "components"]

/** A plugin's id: lower case, digits and dashes, starting with a letter; not a reserved one. */
export const PluginId = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9-]{1,39}$/),
  Schema.makeFilter((id) =>
    RESERVED_PLUGIN_IDS.includes(id) ? `The id ${id} is the core's: a plugin takes another.` : true,
  ),
)

/**
 * The categories of the sidebar and of the Plugins page, in their order. The core holds this list
 * and names no plugin in it: a plugin picks one in its manifest, and nobody adds one.
 * `contributing` (for the people who work on Daive's own code) comes last and starts folded.
 */
export const NAV_CATEGORIES = [
  "claude",
  "automations",
  "work",
  "knowledge",
  "interfaces",
  "tooling",
  "contributing",
] as const

export const NavCategory = Schema.Literals(NAV_CATEGORIES)
export type NavCategory = typeof NavCategory.Type

/** Where a plugin whose manifest names no category goes. The server warns about it. */
export const FALLBACK_CATEGORY: NavCategory = "work"

/** The category of a plugin: its manifest's, `FALLBACK_CATEGORY` without one. */
export const categoryOf = (manifest: {
  readonly category?: NavCategory | undefined
}): NavCategory => manifest.category ?? FALLBACK_CATEGORY

/**
 * An action kind's name: the local name a plugin registers it under (`Catalog.registerActionKind`),
 * with no dot, because an action kind is global and takes no plugin's prefix.
 */
export const ActionKindName = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,39}$/))

/**
 * What a plugin may read beyond what every plugin reads, each declared in its manifest and shown in
 * its settings, the only exceptions to « never what was said » a manifest declares: `sessionEdits`,
 * the code Claude writes in the sessions and the few words that led to it (`SessionEdits`);
 * `conversations`, my messages and what Claude said in them (`SessionTexts`).
 */
export const PLUGIN_READS = ["sessionEdits", "conversations"] as const

export const PluginRead = Schema.Literals(PLUGIN_READS)
export type PluginRead = typeof PluginRead.Type

/**
 * What a plugin says of itself, in `daive-plugin.json` at its root: enough to list it and to load
 * it in order, without running any of its code.
 */
export class PluginManifest extends Schema.Class<PluginManifest>("PluginManifest")({
  /** Its id, the one name it goes by: its folder may be called anything. */
  id: PluginId,
  /** The name shown in the interface. */
  name: Schema.String,
  /** One sentence, shown under its name on the Plugins page. */
  description: Schema.String,
  /**
   * The plugins it needs, by id: each is loaded before it, and a project that lists it must list
   * them. A plugin that imports another one's package lists it here.
   */
  dependencies: Schema.optionalKey(Schema.Array(PluginId)),
  /**
   * The plugins it uses when the project lists them, by id: each is loaded before it, and what it
   * provides is reachable as an option (`Effect.serviceOption`).
   */
  uses: Schema.optionalKey(Schema.Array(PluginId)),
  /** Its category (`NAV_CATEGORIES`); without it, `FALLBACK_CATEGORY`, and the server warns. */
  category: Schema.optionalKey(NavCategory),
  /**
   * The action kinds it registers through the `Catalog` facet. An action kind is one global name,
   * so each is declared here and by this plugin alone: the core refuses a registration of a kind
   * that is not listed, and two plugins that list the same one. The web side names them in
   * `actionLooks`, which the architecture rules check against this list.
   */
  actionKinds: Schema.optionalKey(Schema.Array(ActionKindName)),
  /**
   * What it reads beyond what every plugin reads (`PLUGIN_READS`): refused unless listed here, and
   * its settings say so.
   */
  reads: Schema.optionalKey(Schema.Array(PluginRead)),
  /** Whether it is experimental: Daive says so wherever the person meets it. */
  experimental: Schema.optionalKey(Schema.Boolean),
}) {}

/** Decodes the text of a `daive-plugin.json`. */
export const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(PluginManifest))
