import { join } from "node:path"
import { isTextKey, literal, type SettingsField, type Text } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import {
  defaultsOf,
  fixedIssues,
  PluginSettingsStore,
  patchIssues,
  shownValues,
  tabIssues,
} from "../../../src/server/settings/index.ts"

const keyOf = (text: Text) => (isTextKey(text) ? text.key : null)

const FIELDS: ReadonlyArray<SettingsField> = [
  { type: "text", name: "url", label: literal("URL"), format: "url", required: true },
  { type: "number", name: "limit", label: literal("Limit"), default: 5, min: 1 },
  { type: "toggle", name: "watch", label: literal("Watch"), default: false },
  { type: "secret", name: "token", label: literal("Token"), required: true },
]

describe("a plugin's values", () => {
  it("are shown over their defaults; keys it no longer declares are kept, not shown", () => {
    assert.deepStrictEqual(shownValues(FIELDS, { url: "https://x.test", old: 1 }), {
      url: "https://x.test",
      limit: 5,
      watch: false,
    })
  })

  it("are judged by field, only the fields of the patch", () => {
    const issues = patchIssues(FIELDS, {}, { limit: 0, token: "t", nope: 1 })
    assert.deepStrictEqual(
      issues.map((issue) => [issue.at, issue.code]),
      [
        ["token", "core.settings.secretApart"],
        ["nope", "core.settings.unknownField"],
        ["limit", "core.settings.min"],
      ],
    )
    // The missing url, already wrong in the file, does not block saving `watch`.
    assert.deepStrictEqual(patchIssues(FIELDS, {}, { watch: true }), [])
  })

  it("default to what each field declares, and nothing for a field without one", () => {
    assert.deepStrictEqual(defaultsOf(FIELDS), { limit: 5, watch: false })
  })

  it("show every field's issue on the tab, a secret judged by whether it is set", () => {
    const status = { updatedAt: null, waiting: null, problem: null }
    const issues = (secrets: Parameters<typeof tabIssues>[2]) =>
      tabIssues(FIELDS, { limit: 5, watch: false }, secrets).map((issue) => issue.at)
    assert.deepStrictEqual(issues({ token: { ...status, state: "unset" } }), ["url", "token"])
    assert.deepStrictEqual(issues({ token: { ...status, state: "set" } }), ["url"])
  })
})

describe("the values a project fixes", () => {
  it("win over the saved ones and the defaults", () => {
    assert.deepStrictEqual(
      shownValues(FIELDS, { url: "https://saved.test", limit: 9 }, { limit: 3 }),
      { url: "https://saved.test", limit: 3, watch: false },
    )
  })

  it("cannot be changed by a save", () => {
    assert.deepStrictEqual(
      patchIssues(FIELDS, {}, { limit: 8, watch: true }, { limit: 3 }).map((issue) => [
        issue.at,
        issue.code,
      ]),
      [["limit", "core.settings.fixedByProject"]],
    )
  })

  it("name declared fields, never a secret, each with a value its field accepts", () => {
    assert.deepStrictEqual(fixedIssues("probe", FIELDS, { url: "https://x.test", limit: 2 }), [])
    assert.deepStrictEqual(
      fixedIssues("probe", FIELDS, {
        limit: 0,
        token: "in a committed file",
        nope: 1,
        watch: () => true,
      }).map((issue) => [issue.at, issue.code, issue.params?.plugin ?? null]),
      [
        ["token", "core.settings.fixedSecret", "probe"],
        ["nope", "core.settings.fixedUnknownField", "probe"],
        ["watch", "core.settings.invalid", null],
        ["limit", "core.settings.min", null],
      ],
    )
  })
})

/** The store of a Daive whose home is `directory`. */
const storeAt = (directory: string) =>
  PluginSettingsStore.layer.pipe(Layer.provide(Home.layerAt(directory)))

describe("PluginSettingsStore", () => {
  it.live("validates a loaded plugin's save, keeps a plugin it does not know as given", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-plugin-values-" })
      yield* Effect.gen(function* () {
        const store = yield* PluginSettingsStore
        // Not loaded: a seed writes before the plugin loads.
        yield* store.save("probe", { url: "not a url", extra: true })
        assert.deepStrictEqual(yield* store.values("probe"), { url: "not a url", extra: true })

        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* store.declare("probe", FIELDS)
            assert.deepStrictEqual(yield* store.values("probe"), {
              limit: 5,
              watch: false,
              url: "not a url",
              extra: true,
            })
            const view = yield* store.view("probe")
            assert.deepStrictEqual(view.fixed, [])
            assert.deepStrictEqual(
              view.issues.map((issue) => [issue.at, issue.code]),
              [["url", "core.settings.url"]],
            )
            const error = yield* Effect.flip(store.save("probe", { url: "ftp://x" }))
            assert.strictEqual(keyOf(error.message), "core.settings.pluginSettingsRefused")
            const saved = yield* store.save("probe", { url: "https://example.test" })
            assert.deepStrictEqual(saved.values, {
              url: "https://example.test",
              limit: 5,
              watch: false,
            })
          }),
        )
        // Unloaded: no tab, its values kept.
        const gone = yield* Effect.flip(store.view("probe"))
        assert.strictEqual(keyOf(gone.message), "core.settings.unknownPlugin")
      }).pipe(Effect.provide(storeAt(directory)))

      const raw = JSON.parse(yield* fs.readFileString(join(directory, "settings.json")))
      assert.deepStrictEqual(raw.plugins.probe, { url: "https://example.test", extra: true })
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("applies the values the project fixes, refuses a change of one, keeps the file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-plugin-values-" })
      yield* Effect.gen(function* () {
        const store = yield* PluginSettingsStore
        yield* store.save("probe", { limit: 9 })
        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* store.declare("probe", FIELDS, { limit: 3 })
            assert.strictEqual((yield* store.values("probe")).limit, 3)
            const view = yield* store.view("probe")
            assert.deepStrictEqual([view.values.limit, view.fixed], [3, ["limit"]])
            const refused = yield* Effect.flip(store.save("probe", { limit: 4 }))
            assert.strictEqual(keyOf(refused.message), "core.settings.pluginSettingsRefused")
            assert.deepStrictEqual(
              refused.issues?.map((issue) => [issue.at, issue.code]),
              [["limit", "core.settings.fixedByProject"]],
            )
          }),
        )
      }).pipe(Effect.provide(storeAt(directory)))
      // What the person saved stays theirs: the project's value is never written over it.
      const raw = JSON.parse(yield* fs.readFileString(join(directory, "settings.json")))
      assert.deepStrictEqual(raw.plugins.probe, { limit: 9 })
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("refuses to declare a plugin whose project fixes a secret, naming both", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-plugin-values-" })
      yield* Effect.gen(function* () {
        const store = yield* PluginSettingsStore
        const refused = yield* Effect.flip(
          Effect.scoped(store.declare("probe", FIELDS, { token: "plain-text-token" })),
        )
        assert.strictEqual(keyOf(refused.message), "core.settings.fixedSecret")
        assert.deepStrictEqual(isTextKey(refused.message) ? refused.message.params : null, {
          plugin: "probe",
          name: "token",
        })
        // The refusal never quotes the value.
        assert.notInclude(JSON.stringify(refused), "plain-text-token")
        assert.strictEqual(yield* store.fields("probe"), null)

        const unknown = yield* Effect.flip(
          Effect.scoped(store.declare("probe", FIELDS, { colour: "red" })),
        )
        assert.strictEqual(keyOf(unknown.message), "core.settings.fixedUnknownField")
      }).pipe(Effect.provide(storeAt(directory)))
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})

describe("a setting of trusted origins", () => {
  const fields: ReadonlyArray<SettingsField> = [
    { type: "origins", name: "trusted", label: literal("Trusted") },
  ]

  it("is mine alone: a project cannot fix it", () => {
    assert.deepStrictEqual(
      fixedIssues("probe", fields, { trusted: ["https://a.example"] }).map((issue) => [
        issue.at,
        issue.code,
      ]),
      [["trusted", "core.settings.fixedMineAlone"]],
    )
  })

  it("takes whole origins and nothing more", () => {
    assert.deepStrictEqual(patchIssues(fields, {}, { trusted: ["https://a.example"] }), [])
    for (const written of [
      "https://a.example/",
      "https://a.example/x",
      "a.example",
      "https://*.example",
      "file:///etc",
    ]) {
      assert.deepStrictEqual(
        patchIssues(fields, {}, { trusted: [written] }).map((issue) => issue.code),
        ["core.settings.origin"],
        written,
      )
    }
  })
})
