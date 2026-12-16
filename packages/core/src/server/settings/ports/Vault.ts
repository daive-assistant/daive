import { Context, type Effect, type Option, type Redacted, Schema } from "effect"

/** The vault could not be read or written. `reason` is in English, for the log, never a value. */
export class VaultError extends Schema.TaggedError<VaultError>()("VaultError", {
  reason: Schema.String,
}) {}

/** A secret as the vault lists it: never its value. */
export interface VaultEntry {
  readonly owner: string
  readonly name: string
  readonly updatedAt: number
}

/**
 * Where secrets live, by owner (`core` or a plugin id) and name. Values
 * only ever leave it as `Redacted`. Adapters: `FileVault` (`secrets.json`, mode 0600),
 * `MemoryVault` (tests). A keychain could be another.
 */
export class Vault extends Context.Service<
  Vault,
  {
    readonly read: (
      owner: string,
      name: string,
    ) => Effect.Effect<Option.Option<Redacted.Redacted<string>>, VaultError>
    readonly write: (
      owner: string,
      name: string,
      value: Redacted.Redacted<string>,
    ) => Effect.Effect<void, VaultError>
    readonly remove: (owner: string, name: string) => Effect.Effect<void, VaultError>
    readonly list: Effect.Effect<ReadonlyArray<VaultEntry>, VaultError>
    /** Every value, for the `Redactor` at start. */
    readonly all: Effect.Effect<ReadonlyArray<Redacted.Redacted<string>>, VaultError>
  }
>()("@daive/core/server/settings/Vault") {}
