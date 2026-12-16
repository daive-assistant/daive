import { join } from "node:path"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Option, Redacted } from "effect"
import { Home, REDACTED_MARK, Redactor } from "../../../src/server/platform/index.ts"
import {
  FileVault,
  MemoryVault,
  SECRETS_FILE_MODE,
  SECRETS_FILE_NAME,
  Secrets,
  SecretsRedaction,
  Vault,
} from "../../../src/server/settings/index.ts"

const TOKEN = "secret-0123456789abcdef4f2a"

/** The vault (and the secrets over it) of a Daive whose home is `directory`. */
const vaultAt = (directory: string) =>
  Secrets.layer.pipe(Layer.provideMerge(FileVault.layer), Layer.provide(Home.layerAt(directory)))

/** What `read` gives once it gives `expected`, or at the last of a hundred tries: a feed follows. */
const settled = <A>(read: Effect.Effect<A>, expected: A) =>
  Effect.gen(function* () {
    let last = yield* read
    for (let tries = 0; tries < 100 && last !== expected; tries++) {
      yield* Effect.sleep("5 millis")
      last = yield* read
    }
    return last
  })

const modeOf = (path: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return (yield* fs.stat(path)).mode & 0o777
  })

describe("FileVault", () => {
  it.live("keeps secrets in secrets.json, mode 0600", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-vault-" })
      const path = join(directory, SECRETS_FILE_NAME)

      yield* Effect.gen(function* () {
        const vault = yield* Vault
        yield* vault.write("forge", "token", Redacted.make(TOKEN))
      }).pipe(Effect.provide(vaultAt(directory)))

      assert.strictEqual(yield* modeOf(path), SECRETS_FILE_MODE)
      // The mode protects the file; the value is plain in it, and nowhere else.
      assert.include(yield* fs.readFileString(path), TOKEN)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("reads back what it wrote, after a restart, and forgets what is removed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-vault-" })

      yield* Effect.gen(function* () {
        const vault = yield* Vault
        yield* vault.write("forge", "token", Redacted.make(TOKEN))
        yield* vault.write("forge", "other", Redacted.make("short"))
        yield* vault.write("hello", "apiKey", Redacted.make("abc"))
      }).pipe(Effect.provide(vaultAt(directory)))

      yield* Effect.gen(function* () {
        const vault = yield* Vault
        const token = yield* vault.read("forge", "token")
        assert.isTrue(Option.isSome(token))
        assert.strictEqual(Redacted.value(Option.getOrThrow(token)), TOKEN)
        assert.deepStrictEqual(
          (yield* vault.list).map(({ owner, name }) => `${owner}/${name}`).sort(),
          ["forge/other", "forge/token", "hello/apiKey"],
        )
        assert.strictEqual((yield* vault.all).length, 3)

        yield* vault.remove("forge", "other")
        yield* vault.remove("hello", "apiKey")
        assert.isTrue(Option.isNone(yield* vault.read("forge", "other")))
        assert.deepStrictEqual(
          (yield* vault.list).map(({ owner, name }) => `${owner}/${name}`),
          ["forge/token"],
        )
      }).pipe(Effect.provide(vaultAt(directory)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("narrows a wider mode found at start to 0600", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-vault-" })
      const path = join(directory, SECRETS_FILE_NAME)
      yield* fs.writeFileString(
        path,
        JSON.stringify({
          version: 1,
          secrets: { forge: { token: { value: TOKEN, updatedAt: 1 } } },
        }),
      )
      yield* fs.chmod(path, 0o644)

      const read = yield* Effect.gen(function* () {
        const vault = yield* Vault
        return yield* vault.read("forge", "token")
      }).pipe(Effect.provide(vaultAt(directory)))

      assert.strictEqual(yield* modeOf(path), SECRETS_FILE_MODE)
      assert.strictEqual(Redacted.value(Option.getOrThrow(read)), TOKEN)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("never shows a value: redacted when printed, a hint only in a status", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-vault-" })

      yield* Effect.gen(function* () {
        const secrets = yield* Secrets
        const status = yield* secrets.set("forge", "token", Redacted.make(TOKEN))
        assert.deepStrictEqual([status.set, status.hint], [true, "4f2a"])
        assert.notInclude(JSON.stringify(status), TOKEN)

        // Shorter than 16 characters: no character is shown.
        const short = yield* secrets.set("forge", "pin", Redacted.make("1234"))
        assert.deepStrictEqual([short.set, short.hint], [true, null])

        const value = Option.getOrThrow(yield* secrets.get("forge", "token"))
        assert.notInclude(String(value), TOKEN)
        assert.notInclude(JSON.stringify(value), TOKEN)
        assert.notInclude(JSON.stringify({ value }), TOKEN)

        const statuses = yield* secrets.status("forge")
        assert.notInclude(JSON.stringify(statuses), TOKEN)
        assert.deepStrictEqual(
          statuses.map((it) => it.hint),
          [null, "4f2a"],
        )

        yield* secrets.clear("forge", "pin")
        assert.isTrue(Option.isNone(yield* secrets.get("forge", "pin")))
      }).pipe(Effect.provide(vaultAt(directory)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("feeds the redactor every secret held, and forgets one cleared", () =>
    Effect.gen(function* () {
      const vault = yield* Vault
      yield* vault.write("forge", "token", Redacted.make(TOKEN))
      yield* Effect.scoped(
        Effect.gen(function* () {
          const secrets = yield* Secrets
          const redactor = yield* Redactor
          // Held before the app serves anything.
          assert.strictEqual(yield* redactor.scrub(`token ${TOKEN}`), `token ${REDACTED_MARK}`)
          const other = "another-secret-value"
          yield* secrets.set("hello", "apiKey", Redacted.make(other))
          assert.strictEqual(yield* settled(redactor.scrub(other), REDACTED_MARK), REDACTED_MARK)
          yield* secrets.clear("hello", "apiKey")
          assert.strictEqual(yield* settled(redactor.scrub(other), other), other)
        }).pipe(
          Effect.provide(
            SecretsRedaction.pipe(Layer.provideMerge(Layer.merge(Secrets.layer, Redactor.layer))),
          ),
        ),
      )
    }).pipe(Effect.provide(MemoryVault.layer)),
  )
})
