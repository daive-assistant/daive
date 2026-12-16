import { Deferred, Effect, Layer, Redacted, Stream } from "effect"
import { Redactor } from "../../platform/index.ts"
import { ClaudeSettings } from "./ClaudeSettings.ts"

/**
 * Feeds the `Redactor` the secret values of the `env` of Claude Code's user settings, as
 * `SecretsRedaction` does the vault's: Claude Code passes them to what it runs, so that a run's
 * log or a message could quote one. Wired by the app beside `SecretsRedaction`.
 */
export const ClaudeSettingsRedaction = Layer.effectDiscard(
  Effect.gen(function* () {
    const settings = yield* ClaudeSettings
    const redactor = yield* Redactor
    // Each value given to the redactor, by its text, so that a change adds and removes the right ones.
    let given = new Map<string, Redacted.Redacted<string>>()
    const loaded = yield* Deferred.make<void>()

    const follow = (values: ReadonlyArray<Redacted.Redacted<string>>) =>
      Effect.gen(function* () {
        // A value of digits alone is no secret worth hiding: every count it matches would go.
        const next = new Map(
          values
            .filter((value) => !/^\d+$/.test(Redacted.value(value).trim()))
            .map((value) => [Redacted.value(value), value] as const),
        )
        for (const [text, value] of next) if (!given.has(text)) yield* redactor.add(value)
        for (const [text, value] of given) if (!next.has(text)) yield* redactor.remove(value)
        given = next
        yield* Deferred.succeed(loaded, undefined)
      })

    yield* Effect.forkScoped(Stream.runForEach(settings.secretValues, follow))
    yield* Effect.addFinalizer(() => Effect.forEach(given.values(), redactor.remove))
    yield* Deferred.await(loaded)
  }),
)
