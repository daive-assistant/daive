import {
  issueOf,
  type PluginSettingsState,
  Refused,
  type SecretStatus,
  SettingsMessages,
} from "@daive/sdk/contracts"
import { Context, Effect, Layer, Redacted, Stream } from "effect"
import { tabIssues } from "../domain/pluginValues.ts"
import { PluginSettingsStore } from "./PluginSettingsStore.ts"
import { type SecretEntry, Secrets } from "./Secrets.ts"
import { SettingsChecks } from "./SettingsChecks.ts"

/** What completes a tab beyond its values. */
interface Facts {
  readonly secrets: ReadonlyArray<SecretEntry>
  readonly checks: ReadonlySet<string>
}

/** A plugin's tab, whole: its secrets' statuses (never a value) and whether it has a check. */
const completed = (state: PluginSettingsState, facts: Facts): PluginSettingsState => {
  const secrets: Record<string, SecretStatus> = {}
  for (const field of state.fields) {
    if (field.type !== "secret") continue
    secrets[field.name] =
      facts.secrets.find((it) => it.owner === state.plugin && it.name === field.name)?.status ??
      Secrets.unset
  }
  return {
    ...state,
    secrets,
    hasCheck: facts.checks.has(state.plugin),
    issues: tabIssues(state.fields, state.values, secrets),
  }
}

/** A secret as it is pasted: the spaces and line ends a copy brings around it are not part of it. */
const trimmed = (value: Redacted.Redacted<string>) => Redacted.make(Redacted.value(value).trim())

/**
 * Settings › Plugins as the web sees it (`SettingsRpcs`): one tab per loaded plugin that declares
 * settings, with its values (the ones its project fixes marked), its secrets' statuses, whether it
 * has a "Test connection", and what is wrong. Saving values and secrets goes through here, so that
 * a loaded plugin only receives what it declared; a plugin that is not loaded is refused (only a
 * sandbox's seed writes for one, straight through `PluginSettingsStore` and `Secrets`).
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
    /** Saves, or clears with `null`, one of its secrets: write-only, a status comes back. */
    readonly setSecret: (
      plugin: string,
      name: string,
      value: Redacted.Redacted<string> | null,
    ) => Effect.Effect<SecretStatus, Refused>
  }
>()("@daive/core/server/settings/PluginSettingsTabs") {
  static readonly layer = Layer.effect(
    PluginSettingsTabs,
    Effect.gen(function* () {
      const store = yield* PluginSettingsStore
      const secrets = yield* Secrets
      const checks = yield* SettingsChecks

      const facts: Stream.Stream<Facts> = Stream.zipLatest(secrets.changes, checks.registered).pipe(
        Stream.map(([secrets, checks]) => ({ secrets, checks })),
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

      const refuseSecret = (name: string, code: "unknownSecret" | "emptySecret") =>
        new Refused({
          message: SettingsMessages.text("secretRefused"),
          issues: [issueOf(SettingsMessages.text(code), name)],
        })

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
        setSecret: Effect.fn("settings.PluginSettingsTabs.setSecret")(function* (
          plugin: string,
          name: string,
          value: Redacted.Redacted<string> | null,
        ) {
          const fields = yield* loaded(plugin)
          if (!fields.some((field) => field.type === "secret" && field.name === name)) {
            return yield* refuseSecret(name, "unknownSecret")
          }
          if (value === null) {
            yield* secrets.clear(plugin, name)
            return Secrets.unset
          }
          const kept = trimmed(value)
          if (Redacted.value(kept) === "") return yield* refuseSecret(name, "emptySecret")
          return yield* secrets.set(plugin, name, kept)
        }),
      })
    }),
  )
}
