import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, saveSecret, TestApp, until } from "@daive/sandbox/testing"
import { assert, layer } from "@effect/vitest"
import { Effect } from "effect"
import { KnowledgePlugin } from "../src/shared/index.ts"
import { ontologyOf } from "./fixtures/graphWorld.ts"

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
const GIVEN = process.env.DAIVE_TEST_NEO4J

layer(TestApp({ plugins: [PLUGIN] }), { excludeTestServices: true })(
  "the graph in the real app",
  (it) => {
    it.effect("saves the ontology before any Neo4j is there, then says that none answers", () =>
      Effect.gen(function* () {
        const core = yield* coreClient
        const knowledge = yield* pluginClient(KnowledgePlugin)
        const before = yield* until(knowledge.WatchHome(), () => true)
        assert.deepStrictEqual(
          [before.state, before.ontology.document],
          [{ _tag: "NotConnected" }, null],
        )

        const document = ontologyOf(`test-app-${Date.now().toString(36)}`)
        const saved = yield* knowledge.SaveOntology({
          document,
          base: null,
          renames: [],
          draft: null,
        })
        assert.deepStrictEqual([saved.document, saved.issues], [document, []])
        // The page of another tab held the file as it was.
        yield* Effect.flip(
          knowledge.SaveOntology({ document, base: null, renames: [], draft: null }),
        )
        assert.deepStrictEqual(yield* knowledge.PreviewOntology({ document, renames: [] }), {
          issues: [],
          misfits: [],
          unread: true,
        })
        const thing = { type: "Service", title: "Payment", text: null, fields: {} }
        yield* Effect.flip(knowledge.SaveThing({ id: null, thing }))

        // Nothing listens there.
        yield* core.SetPluginSettings({
          plugin: "knowledge",
          values: { url: "http://127.0.0.1:9" },
        })
        yield* saveSecret({ owner: "knowledge", name: "password", value: "a-password" })
        const after = yield* until(
          knowledge.WatchHome(),
          ({ state }) => state._tag === "Unreachable",
        )
        assert.strictEqual(after.origin, "http://127.0.0.1:9")
        const check = yield* core.CheckPluginSettings({ plugin: "knowledge" })
        assert.isFalse(check.ok)
      }),
    )

    // The password as the vault puts it in the header, on the Neo4j of `neo4j.test.ts`.
    it.effect.skipIf(GIVEN === undefined)("writes and undoes in a real Neo4j", () =>
      Effect.gen(function* () {
        const { origin, username, password } = new URL(GIVEN ?? "")
        const core = yield* coreClient
        const knowledge = yield* pluginClient(KnowledgePlugin)
        yield* core.SetPluginSettings({
          plugin: "knowledge",
          values: { url: origin, user: decodeURIComponent(username) },
        })
        yield* saveSecret({
          owner: "knowledge",
          name: "password",
          value: decodeURIComponent(password),
        })
        yield* until(knowledge.WatchHome(), ({ state }) => state._tag === "Connected")
        const check = yield* core.CheckPluginSettings({ plugin: "knowledge" })
        assert.isTrue(check.ok)
        const thing = { type: "Service", title: "Payment", text: null, fields: {} }
        const id = yield* knowledge.SaveThing({ id: null, thing })
        const home = yield* until(knowledge.WatchHome(), ({ counts }) => counts.Service === 1)
        const page = yield* until(knowledge.WatchThing({ id }), (one) => one !== null)
        assert.strictEqual(page?.thing.title, "Payment")
        const undone = yield* knowledge.UndoBatch({
          _tag: "Batch",
          id: home.batches[0]?.id ?? "",
        })
        assert.deepStrictEqual(undone, { restored: 1, kept: [] })
      }),
    )
  },
)
