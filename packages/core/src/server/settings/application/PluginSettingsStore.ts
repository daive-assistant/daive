import {
  issueText,
  type PluginSettingsState,
  Refused,
  type SettingsField,
  SettingsMessages,
} from "@daive/sdk/contracts"
import { Context, Effect, Layer, type Scope, Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import {
  defaultsOf,
  fixedIssues,
  fixedValues,
  patchIssues,
  plainFields,
  shownValues,
  tabIssues,
  type Values,
} from "../domain/pluginValues.ts"
import { SETTINGS_FILE_NAME } from "../domain/settingsFile.ts"
import { SETTINGS_FILE_SPEC } from "./Preferences.ts"

/** What a loaded plugin declares, and what its project fixes of it. */
interface Declared {
  readonly fields: ReadonlyArray<SettingsField>
  readonly fixed: Values
}

/**
 * A plugin's tab as far as its values tell: its fields, its values (fixed ones and defaults
 * filled), the names of the fixed ones and their issues. `PluginSettingsTabs` adds the secrets and
 * the check.
 */
const stateOf = (plugin: string, declared: Declared, saved: Values): PluginSettingsState => {
  const values = shownValues(declared.fields, saved, declared.fixed)
  return {
    plugin,
    fields: declared.fields,
    values,
    fixed: Object.keys(declared.fixed),
    secrets: {},
    hasCheck: false,
    issues: tabIssues(plainFields(declared.fields), values, {}),
  }
}

/** The issues of fixed values whose message already names the plugin and the field. */
const NAMING_CODES: ReadonlySet<string> = new Set([
  `${SettingsMessages.namespace}.fixedUnknownField`,
  `${SettingsMessages.namespace}.fixedSecret`,
  `${SettingsMessages.namespace}.fixedMineAlone`,
])

const NOTHING_DECLARED: Declared = { fields: [], fixed: {} }

/**
 * The plugins' values, kept under `plugins.<id>` in `settings.json`, the fields each loaded plugin
 * declares and the values its project fixes (`declare`, while it runs).
 *
 * The file is the truth: a key the plugin no longer declares, or the values of a plugin no longer
 * listed, stay as they are. A value the project fixes (in its `daive.config.ts`) wins over the
 * saved one and cannot be changed here. A loaded plugin's values are judged against its fields on
 * save (`settingsIssues`): the save is refused with one issue per field. A plugin that is not
 * loaded keeps what it is given (a sandbox seed writes before the plugin loads).
 */
export class PluginSettingsStore extends Context.Service<
  PluginSettingsStore,
  {
    /**
     * `plugin`'s fields and the values its project fixes (`options`), until the scope closes,
     * when it is unloaded. Refused, and nothing declared, when the project fixes a field the
     * plugin does not declare, a secret, or a value its field refuses: the plugin's load fails
     * with the first issue's message.
     */
    readonly declare: (
      plugin: string,
      fields: ReadonlyArray<SettingsField>,
      options?: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<void, Refused, Scope.Scope>
    /** The fields of `plugin` while it is loaded, `null` otherwise. */
    readonly fields: (plugin: string) => Effect.Effect<ReadonlyArray<SettingsField> | null>
    /** `plugin`'s tab as far as its values tell; refused while it is not loaded. */
    readonly view: (plugin: string) => Effect.Effect<PluginSettingsState, Refused>
    /** One state per loaded plugin, in the order they were declared; now, then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<PluginSettingsState>>
    /** What `plugin` reads: its declared defaults, then what is saved, then what is fixed. */
    readonly values: (plugin: string) => Effect.Effect<Values>
    /** Top-level keys replaced. `Refused.issues` per field. */
    readonly save: (plugin: string, patch: Values) => Effect.Effect<PluginSettingsState, Refused>
  }
>()("@daive/core/server/settings/PluginSettingsStore") {
  static readonly layer = Layer.effect(
    PluginSettingsStore,
    Effect.gen(function* () {
      const home = yield* Home
      const file = yield* home.file(SETTINGS_FILE_NAME, SETTINGS_FILE_SPEC)
      const saved = yield* SubscriptionRef.make((yield* file.read).plugins)
      const declared = yield* SubscriptionRef.make<ReadonlyMap<string, Declared>>(new Map())

      const savedOf = (plugin: string) =>
        Effect.map(SubscriptionRef.get(saved), (all) => all[plugin] ?? {})
      const declaredOf = (plugin: string) =>
        Effect.map(SubscriptionRef.get(declared), (all) => all.get(plugin) ?? null)

      return PluginSettingsStore.of({
        declare: Effect.fn("settings.PluginSettingsStore.declare")(function* (
          plugin: string,
          fields: ReadonlyArray<SettingsField>,
          options: Readonly<Record<string, unknown>> = {},
        ) {
          const issues = fixedIssues(plugin, fields, options)
          const [first] = issues
          if (first !== undefined) {
            // A value its field refuses: the load says which plugin and which field, the issue
            // says why; a wrong name or a secret already names both.
            const message =
              first.at === undefined || NAMING_CODES.has(first.code)
                ? issueText(first)
                : SettingsMessages.text("fixedInvalid", { plugin, name: first.at })
            return yield* new Refused({ message, issues })
          }
          const held: Declared = { fields, fixed: fixedValues(options) }
          yield* Effect.acquireRelease(
            SubscriptionRef.update(declared, (all) => new Map(all).set(plugin, held)),
            () =>
              SubscriptionRef.update(declared, (all) => {
                const left = new Map(all)
                left.delete(plugin)
                return left
              }),
          )
        }),
        fields: Effect.fn("settings.PluginSettingsStore.fields")(function* (plugin: string) {
          return (yield* declaredOf(plugin))?.fields ?? null
        }),
        view: Effect.fn("settings.PluginSettingsStore.view")(function* (plugin: string) {
          const held = yield* declaredOf(plugin)
          if (held === null) {
            return yield* new Refused({ message: SettingsMessages.text("unknownPlugin") })
          }
          return stateOf(plugin, held, yield* savedOf(plugin))
        }),
        changes: Stream.zipLatest(
          SubscriptionRef.changes(declared),
          SubscriptionRef.changes(saved),
        ).pipe(
          Stream.map(([all, values]) =>
            [...all].map(([plugin, held]) => stateOf(plugin, held, values[plugin] ?? {})),
          ),
        ),
        values: Effect.fn("settings.PluginSettingsStore.values")(function* (plugin: string) {
          const held = (yield* declaredOf(plugin)) ?? NOTHING_DECLARED
          return { ...defaultsOf(held.fields), ...(yield* savedOf(plugin)), ...held.fixed }
        }),
        save: Effect.fn("settings.PluginSettingsStore.save")(function* (
          plugin: string,
          patch: Values,
        ) {
          const held = yield* declaredOf(plugin)
          if (held !== null) {
            const issues = patchIssues(held.fields, yield* savedOf(plugin), patch, held.fixed)
            if (issues.length > 0) {
              return yield* new Refused({
                message: SettingsMessages.text("pluginSettingsRefused"),
                issues,
              })
            }
          }
          // Through `update`: the preferences share the file, and a write of theirs between
          // this read and this write must not be lost.
          const content = yield* file.update((content) => ({
            ...content,
            plugins: { ...content.plugins, [plugin]: { ...content.plugins[plugin], ...patch } },
          }))
          yield* SubscriptionRef.set(saved, content.plugins)
          return stateOf(plugin, held ?? NOTHING_DECLARED, content.plugins[plugin] ?? {})
        }),
      })
    }),
  )
}
