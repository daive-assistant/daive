import {
  type Preferences as PreferencesSchema,
  Refused,
  SettingsMessages,
  type Value,
} from "@daive/sdk/contracts"
import { Context, Effect, Layer, Semaphore, type Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import {
  EMPTY_SETTINGS,
  patchPreferences,
  resolvePreferences,
  SETTINGS_FILE_NAME,
  SETTINGS_FILE_VERSION,
  SettingsFileSchema,
} from "../domain/settingsFile.ts"

/** The person's preferences. */
export type PreferencesValue = PreferencesSchema

/** Top-level keys replaced; each value must be valid for its key. */
export type PreferencesPatch = Readonly<Record<string, Value>>

/** How `settings.json` is opened, by `Preferences` and `PluginSettingsStore` alike (one file). */
export const SETTINGS_FILE_SPEC = {
  schema: SettingsFileSchema,
  version: SETTINGS_FILE_VERSION,
  empty: EMPTY_SETTINGS,
} as const

/**
 * The person's preferences, kept under `preferences` in `settings.json`: the theme, the policy of
 * a new workspace's worktrees, the defaults of a new session. A key the file lacks takes its
 * default; a key Daive does not know stays in the file.
 */
export class Preferences extends Context.Service<
  Preferences,
  {
    readonly get: Effect.Effect<PreferencesValue>
    /** Now, then on every change. */
    readonly changes: Stream.Stream<PreferencesValue>
    /** Refused with one issue per wrong key (`at` = the key); nothing changes then. */
    readonly set: (patch: PreferencesPatch) => Effect.Effect<PreferencesValue, Refused>
  }
>()("@daive/core/server/settings/Preferences") {
  static readonly layer = Layer.effect(
    Preferences,
    Effect.gen(function* () {
      const home = yield* Home
      const file = yield* home.file(SETTINGS_FILE_NAME, SETTINGS_FILE_SPEC)
      const current = yield* SubscriptionRef.make(
        resolvePreferences((yield* file.read).preferences),
      )
      const setting = yield* Semaphore.make(1)

      const set = Effect.fn("settings.Preferences.set")(function* (patch: PreferencesPatch) {
        return yield* setting.withPermits(1)(
          Effect.gen(function* () {
            const outcome = patchPreferences(yield* SubscriptionRef.get(current), patch)
            if (outcome._tag === "Refused") {
              return yield* new Refused({
                message: SettingsMessages.text("preferencesRefused"),
                issues: outcome.issues,
              })
            }
            // Through `update`: the plugins' values share the file, and a write of theirs
            // between this read and this write must not be lost.
            yield* file.update((content) => ({
              ...content,
              preferences: { ...content.preferences, ...outcome.replaced },
            }))
            yield* SubscriptionRef.set(current, outcome.preferences)
            return outcome.preferences
          }),
        )
      })

      return Preferences.of({
        get: SubscriptionRef.get(current),
        changes: SubscriptionRef.changes(current),
        set,
      })
    }),
  )
}
