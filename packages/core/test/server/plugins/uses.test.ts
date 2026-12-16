import { fileURLToPath } from "node:url"
import type { Plugin } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { seen } from "../../fixtures/uses/seen.ts"
import { first } from "../../helpers.ts"

/** Two plugins: `consumer` uses `provider` when the project lists it. */
const CONSUMER = fileURLToPath(new URL("../../fixtures/uses/consumer", import.meta.url))
const PROVIDER = fileURLToPath(new URL("../../fixtures/uses/provider", import.meta.url))

const stateOf = (plugins: ReadonlyArray<Plugin>, id: string) =>
  plugins.find((one) => one.manifest.id === id)?.state

/** The plugins an app on `folders` lists, and what `consumer` found when it loaded. */
const run = (folders: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const plugins = yield* first((yield* coreClient).WatchPlugins())
    return { plugins, seen: [...seen] }
  }).pipe(
    Effect.scoped,
    Effect.provide(TestApp({ plugins: folders })),
    // Before the app starts, which loads the plugins.
    (app) =>
      Effect.andThen(
        Effect.sync(() => seen.splice(0)),
        app,
      ),
  )

describe("a plugin that uses another one", () => {
  it.live("runs alone when the project does not list the plugin it uses", () =>
    Effect.gen(function* () {
      const { plugins, seen } = yield* run([CONSUMER])
      assert.strictEqual(stateOf(plugins, "consumer"), "active")
      assert.deepStrictEqual(seen, [null])
    }),
  )

  it.live("gets what the used plugin gives, loaded first, whatever the order listed", () =>
    Effect.gen(function* () {
      const { plugins, seen } = yield* run([CONSUMER, PROVIDER])
      assert.strictEqual(stateOf(plugins, "consumer"), "active")
      assert.strictEqual(stateOf(plugins, "provider"), "active")
      assert.deepStrictEqual(seen, ["hello"])
      assert.deepStrictEqual(plugins.find((one) => one.manifest.id === "consumer")?.manifest.uses, [
        "provider",
      ])
    }),
  )
})
