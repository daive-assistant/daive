import { PluginManifest, type PluginSettingsState } from "@daive/sdk/contracts"
import * as Sdk from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, layer } from "@effect/vitest"
import { Context, Effect, Exit, Fiber, Option, Redacted, Scope, Stream } from "effect"
import { sourceAt } from "../../../src/project/index.ts"
import { Redactor } from "../../../src/server/platform/index.ts"
import { PluginEnvFactory } from "../../../src/server/plugins/index.ts"
import { coreClient, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { Greeter } from "../../fixtures/plugins/greeter/src/shared/plugin.ts"
import { FIXTURE_PLUGINS, first, GREETER, keyOf } from "../../helpers.ts"

const SECRET = "greeter-api-key-0123456789"

const tabOf = (states: ReadonlyArray<PluginSettingsState>, plugin = "greeter") =>
  states.find((state) => state.plugin === plugin)

layer(TestApp({ plugins: [GREETER] }), { excludeTestServices: true })(
  "settings over WebSocket",
  (it) => {
    describe("a plugin's tab", () => {
      it.effect("lists its fields, its defaults, its secrets' statuses and its check", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const tab = tabOf(
            yield* first(client.WatchPluginSettings(), (all) => tabOf(all) !== undefined),
          )
          assert.deepStrictEqual(
            tab?.fields.map((field) => [field.type, field.name]),
            [
              ["text", "greeting"],
              ["secret", "apiKey"],
            ],
          )
          assert.deepStrictEqual(tab?.values, { greeting: "Hello" })
          assert.deepStrictEqual(tab?.secrets.apiKey, { set: false, hint: null, updatedAt: null })
          assert.isTrue(tab?.hasCheck)
          assert.deepStrictEqual(tab?.issues, [])
        }),
      )

      it.effect("refuses a save by field, keeping what was saved", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const error = yield* Effect.flip(
            client.SetPluginSettings({
              plugin: "greeter",
              values: { greeting: "  ", apiKey: "in the clear", made: "up" },
            }),
          )
          assert.strictEqual(keyOf(error), "core.settings.pluginSettingsRefused")
          const issues = error._tag === "Refused" ? (error.issues ?? []) : []
          assert.deepStrictEqual(
            issues.map((issue) => [issue.at, issue.code]),
            [
              ["apiKey", "core.settings.secretApart"],
              ["made", "core.settings.unknownField"],
              ["greeting", "core.settings.required"],
            ],
          )
          const saved = yield* client.SetPluginSettings({
            plugin: "greeter",
            values: { greeting: "Hey" },
          })
          assert.deepStrictEqual(saved.values, { greeting: "Hey" })
          const tab = tabOf(
            yield* first(
              client.WatchPluginSettings(),
              (all) => tabOf(all)?.values.greeting === "Hey",
            ),
          )
          assert.deepStrictEqual(tab?.values, { greeting: "Hey" })
        }),
      )

      it.effect("saves a secret apart: a status comes back, never its value", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const unknown = yield* Effect.flip(
            client.SetPluginSecret({
              plugin: "greeter",
              name: "greeting",
              value: Redacted.make(SECRET),
            }),
          )
          assert.strictEqual(keyOf(unknown), "core.settings.secretRefused")
          const empty = yield* Effect.flip(
            client.SetPluginSecret({
              plugin: "greeter",
              name: "apiKey",
              value: Redacted.make(" \n"),
            }),
          )
          assert.strictEqual(
            empty._tag === "Refused" ? empty.issues?.[0]?.code : null,
            "core.settings.emptySecret",
          )

          // Pasted with the line end a copy brings: kept without it.
          const status = yield* client.SetPluginSecret({
            plugin: "greeter",
            name: "apiKey",
            value: Redacted.make(`${SECRET}\n`),
          })
          assert.isTrue(status.set)
          assert.strictEqual(status.hint, "6789")
          assert.notInclude(JSON.stringify(status), SECRET)

          const tab = tabOf(
            yield* first(
              client.WatchPluginSettings(),
              (all) => tabOf(all)?.secrets.apiKey?.set === true,
            ),
          )
          assert.strictEqual(tab?.secrets.apiKey?.hint, "6789")
          assert.notInclude(JSON.stringify(tab), SECRET)

          // From now on, the Redactor scrubs it from what Daive writes or sends.
          const redactor = yield* Redactor
          assert.notInclude(yield* redactor.scrub(`token=${SECRET}`), SECRET)
        }),
      )

      it.effect("refuses values and secrets for a plugin that is not loaded", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const values = yield* Effect.flip(
            client.SetPluginSettings({ plugin: "nowhere", values: { made: "up" } }),
          )
          assert.strictEqual(keyOf(values), "core.settings.unknownPlugin")
          for (const plugin of ["nowhere", "core"]) {
            const secret = yield* Effect.flip(
              client.SetPluginSecret({ plugin, name: "apiKey", value: Redacted.make(SECRET) }),
            )
            assert.strictEqual(keyOf(secret), "core.settings.unknownPlugin")
          }
        }),
      )

      it.effect("tells the plugin a secret changed, by its name, never its value", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const scope = yield* Scope.make()
          const factory = Option.getOrThrow(yield* Effect.serviceOption(PluginEnvFactory))
          // A plugin of its own, with a secret: Greeter's facets stay as they are.
          const env = yield* factory.make(
            {
              manifest: new PluginManifest({ id: "probe", name: "Probe", description: "" }),
              directory: "/nowhere",
              entries: {},
              options: {},
            },
            scope,
            {
              settings: [{ type: "secret", name: "apiKey", label: { literal: "Key" } }],
              notices: [],
              events: [],
              store: null,
              tools: [],
            },
          )
          const settings = Context.get(env, Sdk.PluginSettings)
          const told = yield* settings.secretsChanges.pipe(
            Stream.take(2),
            Stream.runCollect,
            Effect.forkIn(scope),
          )
          yield* Effect.sleep("50 millis")
          yield* client.SetPluginSecret({
            plugin: "probe",
            name: "apiKey",
            value: Redacted.make(`${SECRET}-next`),
          })
          const both = yield* Fiber.join(told)
          assert.deepStrictEqual([...both].at(-1), ["apiKey"])
          assert.notInclude(JSON.stringify([...both]), SECRET)
          yield* Scope.close(scope, Exit.void)
        }),
      )

      it.effect("tests the connection on the saved values", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* client.SetPluginSecret({ plugin: "greeter", name: "apiKey", value: null })
          const missing = yield* client.CheckPluginSettings({ plugin: "greeter" })
          assert.isFalse(missing.ok)

          yield* client.SetPluginSettings({ plugin: "greeter", values: { greeting: "Good day" } })
          yield* client.SetPluginSecret({
            plugin: "greeter",
            name: "apiKey",
            value: Redacted.make(SECRET),
          })
          const ready = yield* client.CheckPluginSettings({ plugin: "greeter" })
          assert.isTrue(ready.ok)
          assert.isTrue(ready.facts.some((fact) => fact.value === "Good day"))
          assert.notInclude(JSON.stringify(ready), SECRET)

          const none = yield* Effect.flip(client.CheckPluginSettings({ plugin: "nope" }))
          assert.strictEqual(keyOf(none), "core.settings.noCheck")
        }),
      )
    })
  },
)

describe("a value the project fixes", () => {
  it.live("wins over the saved one, cannot be changed here, and is what the plugin reads", () =>
    Effect.gen(function* () {
      const source = yield* Effect.orDie(sourceAt(GREETER, "local"))
      yield* Effect.gen(function* () {
        const client = yield* coreClient
        const tab = tabOf(
          yield* first(client.WatchPluginSettings(), (all) => tabOf(all) !== undefined),
        )
        assert.deepStrictEqual(tab?.values, { greeting: "Hi" })
        assert.deepStrictEqual(tab?.fixed, ["greeting"])

        const refused = yield* Effect.flip(
          client.SetPluginSettings({ plugin: "greeter", values: { greeting: "Yo" } }),
        )
        assert.deepStrictEqual(
          (refused._tag === "Refused" ? (refused.issues ?? []) : []).map((issue) => [
            issue.at,
            issue.code,
          ]),
          [["greeting", "core.settings.fixedByProject"]],
        )
        const greeter = yield* pluginClient(Greeter)
        assert.strictEqual(yield* greeter.Greet({ name: "Ada" }), "Hi, Ada (#1)")
      }).pipe(
        Effect.provide(TestApp({ plugins: [{ ...source, options: { greeting: "Hi" } }] })),
        Effect.scoped,
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("that its field refuses keeps the plugin from loading, naming it and the field", () =>
    Effect.gen(function* () {
      const source = yield* Effect.orDie(sourceAt(GREETER, "local"))
      yield* Effect.gen(function* () {
        const client = yield* coreClient
        const plugins = yield* first(client.WatchPlugins())
        const greeter = plugins.find((one) => one.manifest.id === "greeter")
        assert.strictEqual(greeter?.state, "failed")
        assert.deepStrictEqual(greeter?.error, {
          key: "core.settings.fixedInvalid",
          params: { plugin: "greeter", name: "greeting" },
        })
        // Nothing of it was put in place.
        const tabs = yield* first(client.WatchPluginSettings())
        assert.isUndefined(tabOf(tabs))
      }).pipe(
        Effect.provide(TestApp({ plugins: [{ ...source, options: { greeting: "  " } }] })),
        Effect.scoped,
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("is judged for a plugin without a server side too: none is a field of it", () =>
    Effect.gen(function* () {
      const source = yield* Effect.orDie(sourceAt(`${FIXTURE_PLUGINS}/quiet`, "local"))
      yield* Effect.gen(function* () {
        const client = yield* coreClient
        const quiet = (yield* first(client.WatchPlugins())).find(
          (one) => one.manifest.id === "quiet",
        )
        assert.strictEqual(quiet?.state, "failed")
        assert.strictEqual(keyOf(quiet?.error), "core.settings.fixedUnknownField")
      }).pipe(
        Effect.provide(TestApp({ plugins: [{ ...source, options: { token: "sk-in-clear" } }] })),
        Effect.scoped,
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})
