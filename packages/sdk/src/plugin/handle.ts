import type { RpcGroup } from "effect/rpc"
import type { SettingsField } from "../contracts/index.ts"
import {
  type SettingRefs,
  type SettingsDeclaration,
  type SettingsValuesOf,
  settingRefsOf,
  settingsFieldsOf,
} from "./settings.ts"

/** What a plugin declares once, in a module every side of it imports (`src/shared/plugin.ts`). */
export interface PluginDeclaration {
  /** The RPCs its web side calls, served on a WebSocket of its own. */
  readonly rpcs?: RpcGroup.Any
  /** Its tab under Settings › Plugins, by name (`setting.url({ … })`), in order. */
  readonly settings?: SettingsDeclaration
}

/** The RPCs of the declaration `D`, `undefined` when it has none. */
type RpcsOf<D> = D extends { readonly rpcs: infer G } ? G : undefined

/** The settings of the declaration `D`. */
type SettingsDeclOf<D> = D extends { readonly settings: infer S } ? S : undefined

/** What the core reads of a plugin, as data: nothing changes on the wire nor in the load checks. */
export interface PluginDeclared {
  readonly settings: ReadonlyArray<SettingsField>
}

/**
 * A plugin, declared once (`definePlugin`): its id, as its manifest says it, its RPCs and its
 * settings, by reference. Its server, web and sandbox sides and its tests are written with it, so
 * that a name mistyped is TypeScript's error, not a sandbox that waits forever.
 */
export interface PluginHandle<Id extends string, D extends PluginDeclaration> {
  readonly id: Id
  readonly rpcs: RpcsOf<D>
  /** Its settings by name (`Plugin.settings.url`): `PluginSettings.read`, `.secret` take them. */
  readonly settings: SettingRefs<SettingsDeclOf<D>>
  readonly declared: PluginDeclared
}

/** Any plugin's handle. */
// biome-ignore lint/suspicious/noExplicitAny: any declaration
export type AnyPluginHandle = PluginHandle<string, any>

/** The values of the settings of the plugin `H`, by name, secrets aside, as they are read. */
export type SettingsOf<H extends { readonly settings: unknown }> = SettingsValuesOf<H["settings"]>

/**
 * The plugin `id` (the one of its `daive-plugin.json`: the core refuses to load a side declared
 * for another), and what it declares. Call it once, in `src/shared/plugin.ts`.
 */
export const definePlugin = <const Id extends string, const D extends PluginDeclaration>(
  id: Id,
  declaration: D,
): PluginHandle<Id, D> => {
  const settings = declaration.settings ?? {}
  return {
    id,
    rpcs: declaration.rpcs as RpcsOf<D>,
    settings: settingRefsOf(id, settings) as SettingRefs<SettingsDeclOf<D>>,
    declared: { settings: settingsFieldsOf(settings) },
  }
}
