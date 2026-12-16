import { Clock, Effect, Layer, Option, type Redacted } from "effect"
import { Vault, type VaultEntry } from "../ports/Vault.ts"

interface Held extends VaultEntry {
  readonly value: Redacted.Redacted<string>
}

/** The vault in memory, for tests: nothing reaches the disk. */
export const MemoryVault = {
  layer: Layer.sync(Vault, () => {
    const secrets = new Map<string, Held>()
    const keyOf = (owner: string, name: string) => JSON.stringify([owner, name])
    return Vault.of({
      read: Effect.fn("settings.Vault.read")(function* (owner: string, name: string) {
        return yield* Effect.sync(() =>
          Option.map(Option.fromNullishOr(secrets.get(keyOf(owner, name))), ({ value }) => value),
        )
      }),
      write: Effect.fn("settings.Vault.write")(function* (
        owner: string,
        name: string,
        value: Redacted.Redacted<string>,
      ) {
        const updatedAt = yield* Clock.currentTimeMillis
        secrets.set(keyOf(owner, name), { owner, name, value, updatedAt })
      }),
      remove: Effect.fn("settings.Vault.remove")(function* (owner: string, name: string) {
        yield* Effect.sync(() => secrets.delete(keyOf(owner, name)))
      }),
      list: Effect.sync(() =>
        [...secrets.values()].map(({ owner, name, updatedAt }) => ({ owner, name, updatedAt })),
      ),
      all: Effect.sync(() => [...secrets.values()].map(({ value }) => value)),
    })
  }),
}
