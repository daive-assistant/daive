import { join } from "node:path"
import { DEFAULT_PREFERENCES, isTextKey, type Text } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Stream } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { PluginSettingsStore, Preferences } from "../../../src/server/settings/index.ts"

/** The key of a refusal's text: tests assert on keys, never on sentences. */
const keyOf = (text: Text) => (isTextKey(text) ? text.key : null)

/** The preferences and plugins' values of a Daive whose home is `directory`. */
const settingsAt = (directory: string) =>
  Layer.merge(Preferences.layer, PluginSettingsStore.layer).pipe(
    Layer.provide(Home.layerAt(directory)),
  )

describe("Preferences", () => {
  it.live("starts from the defaults, saves a patch and reads it back after a restart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-prefs-" })
      const worktrees = { root: "../trees", branch: "work/{name}" }

      yield* Effect.gen(function* () {
        const preferences = yield* Preferences
        assert.deepStrictEqual(yield* preferences.get, DEFAULT_PREFERENCES)
        const saved = yield* preferences.set({ theme: "dark", worktrees })
        assert.deepStrictEqual([saved.theme, saved.worktrees], ["dark", worktrees])
        assert.deepStrictEqual(saved.sessions, DEFAULT_PREFERENCES.sessions)
        // The stream gives the value now, as the web reads it on (re)connection.
        const [now] = yield* preferences.changes.pipe(Stream.take(1), Stream.runCollect)
        assert.strictEqual(now?.theme, "dark")
      }).pipe(Effect.provide(settingsAt(directory)))

      const raw = JSON.parse(yield* fs.readFileString(join(directory, "settings.json")))
      assert.strictEqual(raw.version, 1)
      assert.deepStrictEqual(raw.preferences, { theme: "dark", worktrees })

      yield* Effect.gen(function* () {
        const preferences = yield* Preferences
        const back = yield* preferences.get
        assert.deepStrictEqual([back.theme, back.worktrees], ["dark", worktrees])
      }).pipe(Effect.provide(settingsAt(directory)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("refuses an unknown key or a wrong value, by key, and changes nothing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-prefs-" })

      yield* Effect.gen(function* () {
        const preferences = yield* Preferences
        const refused = yield* Effect.flip(
          preferences.set({ theme: "light", colour: "red", worktrees: { root: 3 } }),
        )
        assert.strictEqual(keyOf(refused.message), "core.settings.preferencesRefused")
        assert.deepStrictEqual(
          refused.issues?.map((issue) => [issue.code, issue.at]),
          [
            ["core.settings.unknownPreference", "colour"],
            ["core.settings.invalid", "worktrees"],
          ],
        )
        assert.strictEqual((yield* preferences.get).theme, "system")
      }).pipe(Effect.provide(settingsAt(directory)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("keeps the session defaults within their bounds", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-prefs-" })

      yield* Effect.gen(function* () {
        const preferences = yield* Preferences
        const saved = yield* preferences.set({
          sessions: { permissionMode: "plan", model: "opus", effort: "high", parkAfterMinutes: 30 },
        })
        assert.deepStrictEqual(
          [saved.sessions.effort, saved.sessions.parkAfterMinutes],
          ["high", 30],
        )
        // Out of bounds: refused by key.
        const refused = yield* Effect.flip(
          preferences.set({
            sessions: { permissionMode: "plan", model: null, effort: null, parkAfterMinutes: 0 },
          }),
        )
        assert.deepStrictEqual(
          refused.issues?.map((issue) => issue.at),
          ["sessions"],
        )
        assert.strictEqual((yield* preferences.get).sessions.parkAfterMinutes, 30)
      }).pipe(Effect.provide(settingsAt(directory)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("keeps what it does not know, and a broken key falls back alone", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-prefs-" })
      const path = join(directory, "settings.json")
      yield* fs.writeFileString(
        path,
        JSON.stringify({
          version: 1,
          preferences: { theme: "dark", worktrees: "broken", later: { kept: true } },
          plugins: { gone: { url: "https://example.test" } },
        }),
      )

      yield* Effect.gen(function* () {
        const preferences = yield* Preferences
        const store = yield* PluginSettingsStore
        const read = yield* preferences.get
        assert.deepStrictEqual(
          [read.theme, read.worktrees],
          ["dark", DEFAULT_PREFERENCES.worktrees],
        )

        yield* preferences.set({ theme: "light" })
        yield* store.save("hello", { greeting: "Hello" })
      }).pipe(Effect.provide(settingsAt(directory)))

      const raw = JSON.parse(yield* fs.readFileString(path))
      assert.deepStrictEqual(raw.preferences, {
        theme: "light",
        worktrees: "broken",
        later: { kept: true },
      })
      assert.deepStrictEqual(raw.plugins, {
        gone: { url: "https://example.test" },
        hello: { greeting: "Hello" },
      })
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
