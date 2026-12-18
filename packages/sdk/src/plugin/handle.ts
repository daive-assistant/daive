import type { RpcGroup } from "effect/rpc"
import {
  type EntityRef,
  type EventDeclaration,
  entityRefOf,
  type NoticeKind,
  type SettingsField,
} from "../contracts/index.ts"
import {
  type EventRefs,
  type EventsDeclaration,
  eventDeclarationsOf,
  eventRefsOf,
  type NoticeRefs,
  type NoticesDeclaration,
  noticeKindsOf,
  noticeRefsOf,
} from "./events.ts"
import {
  type SettingRefs,
  type SettingsDeclaration,
  type SettingsValuesOf,
  settingRefsOf,
  settingsFieldsOf,
} from "./settings.ts"
import type { StoreSpec } from "./store.ts"
import { type ToolRefs, type ToolsDeclaration, toolRefsOf } from "./tools.ts"

/** What a plugin declares once, in a module every side of it imports (`src/shared/plugin.ts`). */
export interface PluginDeclaration {
  /** The RPCs its web side calls, served on a WebSocket of its own. */
  readonly rpcs?: RpcGroup.Any
  /** Its tab under Settings › Plugins, by name (`setting.url({ … })`), in order. */
  readonly settings?: SettingsDeclaration
  /** What it keeps of an outside service (`defineStore`): its kinds of rows and its sources. */
  readonly store?: StoreSpec
  /**
   * What it records (`event({ … })`): `{ name: event(…) }`, or `{ kind: { name: event(…) } }`
   * where `kind` is a kind of `store`, each event of the group about one of its rows. An event
   * that tells the person declares its notice in it.
   */
  readonly events?: EventsDeclaration
  /** The notices it tells without an event of their own (`notice({ … })`), by name. */
  readonly notices?: NoticesDeclaration
  /** The tools it gives Claude Code's sessions (`tool({ … })`), by name. */
  readonly tools?: ToolsDeclaration
}

/** The RPCs of the declaration `D`, `undefined` when it has none. */
type RpcsOf<D> = D extends { readonly rpcs: infer G } ? G : undefined

/** The settings of the declaration `D`. */
type SettingsDeclOf<D> = D extends { readonly settings: infer S } ? S : undefined

/** The events of the declaration `D`. */
type EventsDeclOf<D> = D extends { readonly events: infer E } ? E : undefined

/** The notices of the declaration `D`. */
type NoticesDeclOf<D> = D extends { readonly notices: infer N } ? N : undefined

/** The tools of the declaration `D`. */
type ToolsDeclOf<D> = D extends { readonly tools: infer T } ? T : undefined

/** The kinds of the store of the declaration `D`, by name. */
export type StoreKindsOf<D> = D extends { readonly store: { readonly kinds: infer K } }
  ? keyof K & string
  : never

/** What the core reads of a plugin, as data: nothing changes on the wire nor in the load checks. */
export interface PluginDeclared {
  readonly settings: ReadonlyArray<SettingsField>
  readonly events: ReadonlyArray<EventDeclaration>
  readonly notices: ReadonlyArray<NoticeKind>
  readonly store: StoreSpec | undefined
}

/**
 * A plugin, declared once (`definePlugin`): its id, as its manifest says it, its RPCs, its
 * settings, its events, its notices and its tools, by reference. Its server, web and sandbox sides and its tests are written with it, so
 * that a name mistyped is TypeScript's error, not a sandbox that waits forever.
 */
export interface PluginHandle<Id extends string, D extends PluginDeclaration> {
  readonly id: Id
  readonly rpcs: RpcsOf<D>
  /** Its settings by name (`Plugin.settings.url`): `PluginSettings.read`, `.secret` take them. */
  readonly settings: SettingRefs<SettingsDeclOf<D>>
  /** Its events by name, or by group (`Plugin.events.merge_request.ready`). */
  readonly events: EventRefs<EventsDeclOf<D>>
  /** Its notices told without an event, by name (`Plugin.notices.message`). */
  readonly notices: NoticeRefs<NoticesDeclOf<D>>
  /** Its sessions' tools by name (`Plugin.tools.greet`): `SessionTools.register` takes them. */
  readonly tools: ToolRefs<ToolsDeclOf<D>>
  /** A row of its store, as an event or a notification names it. */
  readonly entityOf: (kind: StoreKindsOf<D>, id: string | number) => EntityRef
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
  const events = declaration.events ?? {}
  const notices = declaration.notices ?? {}
  return {
    id,
    rpcs: declaration.rpcs as RpcsOf<D>,
    settings: settingRefsOf(id, settings) as SettingRefs<SettingsDeclOf<D>>,
    events: eventRefsOf(id, events) as EventRefs<EventsDeclOf<D>>,
    notices: noticeRefsOf(id, notices) as NoticeRefs<NoticesDeclOf<D>>,
    tools: toolRefsOf(id, declaration.tools ?? {}) as ToolRefs<ToolsDeclOf<D>>,
    entityOf: (kind, rowId) => entityRefOf(id, kind, rowId),
    declared: {
      settings: settingsFieldsOf(settings),
      events: eventDeclarationsOf(events),
      notices: noticeKindsOf(events, notices),
      store: declaration.store,
    },
  }
}
