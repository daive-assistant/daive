import { Deferred, Effect, Layer, Redacted, Stream } from "effect"
import { Redactor } from "../../platform/index.ts"
import { Secrets } from "./Secrets.ts"

/**
 * Feeds the platform's `Redactor` every secret Daive holds: all of them before the app serves
 * anything, then each one saved or cleared, so that what a plugin keeps or shows, and external
 * error messages, are scrubbed of them. Wired by the app, beside `Secrets`.
 */
export const SecretsRedaction = Layer.effectDiscard(
  Effect.gen(function* () {
    const secrets = yield* Secrets
    const redactor = yield* Redactor
    // Each value given to the redactor, by its text, so that a change adds and removes the right ones.
    let given = new Map<string, Redacted.Redacted<string>>()
    const loaded = yield* Deferred.make<void>()

    const follow = (values: ReadonlyArray<Redacted.Redacted<string>>) =>
      Effect.gen(function* () {
        const next = new Map(values.map((value) => [Redacted.value(value), value] as const))
        for (const [text, value] of next) if (!given.has(text)) yield* redactor.add(value)
        for (const [text, value] of given) if (!next.has(text)) yield* redactor.remove(value)
        given = next
        yield* Deferred.succeed(loaded, undefined)
      })

    yield* Effect.forkScoped(Stream.runForEach(secrets.values, follow))
    yield* Effect.addFinalizer(() => Effect.forEach(given.values(), redactor.remove))
    yield* Deferred.await(loaded)
  }),
)
