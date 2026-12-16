import { Clock, Effect, Layer, Option, type Redacted, Schema } from "effect"
import { Home, type HomeFileTooNew } from "../../platform/index.ts"
import { Vault, type VaultEntry } from "../ports/Vault.ts"

/** A secret as `secrets.json` holds it. In memory, its value is `Redacted` from the moment it is read. */
const StoredSecret = Schema.Struct({
  value: Schema.RedactedFromValue(Schema.String),
  updatedAt: Schema.Number,
})

/** `secrets.json` v1: `{ version: 1, secrets: { "<owner>": { "<name>": { value, updatedAt } } } }`. */
const SecretsFile = Schema.Struct({
  version: Schema.Literal(1),
  secrets: Schema.Record(Schema.String, Schema.Record(Schema.String, StoredSecret)),
})
type SecretsFile = typeof SecretsFile.Type

/** Only the person's account reads or writes it. */
export const SECRETS_FILE_MODE = 0o600
export const SECRETS_FILE_NAME = "secrets.json"

const EMPTY: SecretsFile = { version: 1, secrets: {} }

const without = (
  file: SecretsFile,
  owner: string,
  name: string,
): SecretsFile["secrets"][string] => {
  const { [name]: _gone, ...kept } = file.secrets[owner] ?? {}
  return kept
}

/**
 * The vault in `<home>/secrets.json`, mode 0600: a wider mode found at start
 * is narrowed and logged by `Home.file`. Values are plain in the file (the mode protects them) and
 * `Redacted` everywhere in memory.
 */
export const FileVault = {
  layer: Layer.effect(
    Vault,
    Effect.gen(function* () {
      const home = yield* Home
      const file = yield* home.file(SECRETS_FILE_NAME, {
        schema: SecretsFile,
        version: 1,
        empty: EMPTY,
        mode: SECRETS_FILE_MODE,
      })

      const read = Effect.fn("settings.Vault.read")(function* (owner: string, name: string) {
        const content = yield* file.read
        return Option.map(
          Option.fromNullishOr(content.secrets[owner]?.[name]),
          (stored) => stored.value,
        )
      })

      const write = Effect.fn("settings.Vault.write")(function* (
        owner: string,
        name: string,
        value: Redacted.Redacted<string>,
      ) {
        const updatedAt = yield* Clock.currentTimeMillis
        yield* file.update((content) => ({
          ...content,
          secrets: {
            ...content.secrets,
            [owner]: { ...without(content, owner, name), [name]: { value, updatedAt } },
          },
        }))
      })

      const remove = Effect.fn("settings.Vault.remove")(function* (owner: string, name: string) {
        yield* file.update((content) => {
          const kept = without(content, owner, name)
          const { [owner]: _owner, ...others } = content.secrets
          return {
            ...content,
            secrets: Object.keys(kept).length === 0 ? others : { ...others, [owner]: kept },
          }
        })
      })

      const list = Effect.map(file.read, (content) =>
        Object.entries(content.secrets).flatMap(([owner, secrets]) =>
          Object.entries(secrets).map(
            ([name, stored]): VaultEntry => ({ owner, name, updatedAt: stored.updatedAt }),
          ),
        ),
      )

      const all = Effect.map(file.read, (content) =>
        Object.values(content.secrets).flatMap((secrets) =>
          Object.values(secrets).map((stored) => stored.value),
        ),
      )

      return Vault.of({ read, write, remove, list, all })
    }),
  ) satisfies Layer.Layer<Vault, HomeFileTooNew, Home>,
}
