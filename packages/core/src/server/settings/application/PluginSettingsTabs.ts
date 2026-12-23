import {
  type PluginSettingsState,
  Refused,
  type SecretStatus,
  SettingsMessages,
  type VaultState,
} from "@daive/sdk/contracts"
import { Context, Effect, Layer, Stream } from "effect"
import { Keeper, secretStatusOf } from "../../secrets/index.ts"
import { tabIssues } from "../domain/pluginValues.ts"
import { PluginSettingsStore } from "./PluginSettingsStore.ts"
import { SettingsChecks } from "./SettingsChecks.ts"

/** What completes a tab beyond its values. */
interface Facts {
  readonly vault: VaultState
  readonly checks: ReadonlySet<string>
}

/** A plugin's tab, whole: its secrets' statuses (never a value) and whether it has a check. */
const completed = (state: PluginSettingsState, facts: Facts): PluginSettingsState => {
  const secrets: Record<string, SecretStatus> = {}
  for (const field of state.fields) {
    if (field.type !== "secret") continue
    secrets[field.name] = secretStatusOf(facts.vault, state.plugin, field.name)
  }
  return {
    ...state,
    secrets,
    hasCheck: facts.checks.has(state.plugin),
    issues: tabIssues(state.fields, state.values, secrets),
  }
}

/**
 * Settings › Plugins as the web sees it (`SettingsRpcs`): one tab per loaded plugin that declares
 * settings, with its values (the ones its project fixes marked), its secrets' statuses, whether it
 * has a "Test connection", and what is wrong. Saving values goes through here, so that a loaded
 * plugin only receives what it declared; a plugin that is not loaded is refused (only a sandbox's
 * seed writes for one, straight through `PluginSettingsStore`). A secret is typed on the vault's
 * page, never here.
 */
export class PluginSettingsTabs extends Context.Service<
  PluginSettingsTabs,
  {
    /** One per loaded plugin with fields; now, then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<PluginSettingsState>>
    /** Saves values (top-level keys replaced); refused with one issue per field. */
    readonly save: (
      plugin: string,
      values: PluginSettingsState["values"],
    ) => Effect.Effect<PluginSettingsState, Refused>
  }
>()("@daive/core/server/settings/PluginSettingsTabs") {
  static readonly layer = Layer.effect(
    PluginSettingsTabs,
    Effect.gen(function* () {
      const store = yield* PluginSettingsStore
      const keeper = yield* Keeper
      const checks = yield* SettingsChecks

      const facts: Stream.Stream<Facts> = Stream.zipLatest(keeper.changes, checks.registered).pipe(
        Stream.map(([vault, checks]) => ({ vault, checks })),
      )

      const complete = (state: PluginSettingsState) =>
        Effect.map(Stream.runHead(facts), (now) =>
          now._tag === "Some" ? completed(state, now.value) : state,
        )

      /** The fields of `plugin`, refused when it is not loaded. */
      const loaded = (plugin: string) =>
        Effect.flatMap(store.fields(plugin), (fields) =>
          fields === null
            ? Effect.fail(new Refused({ message: SettingsMessages.text("unknownPlugin") }))
            : Effect.succeed(fields),
        )

      return PluginSettingsTabs.of({
        changes: Stream.zipLatest(store.changes, facts).pipe(
          Stream.map(([states, now]) =>
            states.filter((state) => state.fields.length > 0).map((state) => completed(state, now)),
          ),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),
        save: Effect.fn("settings.PluginSettingsTabs.save")(function* (
          plugin: string,
          values: PluginSettingsState["values"],
        ) {
          yield* loaded(plugin)
          return yield* complete(yield* store.save(plugin, values))
        }),
      })
    }),
  )
}
