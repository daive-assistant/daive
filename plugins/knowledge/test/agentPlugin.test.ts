import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp, until } from "@daive/sandbox/testing"
import { newDraftId, operationToolName } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Effect, FileSystem, Layer, Stream } from "effect"
import { KEEPER_TOOLS, KnowledgePlugin, READING_TOOLS } from "../src/shared/index.ts"
import { ONTOLOGY } from "./agentFakes.ts"

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

layer(Layer.merge(TestApp({ plugins: [PLUGIN] }), NodeServices.layer), {
  excludeTestServices: true,
})("Claude's side in the real app", (it) => {
  it.effect("offers its tools to the agents, by their names", () =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const { tools } = yield* until(core.WatchCatalog(), (all) => all.tools.length > 0)
      const offered = new Set(tools.map(({ id }) => operationToolName(id)))
      for (const name of [...READING_TOOLS, ...KEEPER_TOOLS]) {
        assert.isTrue(offered.has(KnowledgePlugin.tools[name].fullName), name)
      }
    }),
  )

  it.effect("keeps a note any session leaves, in the inbox of my page", () =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const knowledge = yield* pluginClient(KnowledgePlugin)
      const folder = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()
      const workspace = yield* core.AddWorkspace({ path: folder })
      const { id } = yield* core.CreateSession({ workspace: workspace.id })
      const note = { note: "The clock of payments is late." }
      yield* core.SendToSession({ id, text: `call knowledge_remember ${JSON.stringify(note)}` })
      const entries = yield* core.WatchSession({ id }).pipe(
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
        Stream.runCollect,
        Effect.timeout("20 seconds"),
      )
      assert.include(JSON.stringify(entries), "Kept, but it only waits.")
      const home = yield* until(knowledge.WatchHome(), ({ inbox }) => inbox.length > 0)
      assert.strictEqual(home.inbox[0]?.title, note.note)
      yield* knowledge.SkipItem({ id: home.inbox[0]?.id ?? "" })
      yield* until(knowledge.WatchHome(), ({ inbox }) => inbox.length === 0)
    }),
  )

  it.effect("writes the ontology from its draft, which goes", () =>
    Effect.gen(function* () {
      const knowledge = yield* pluginClient(KnowledgePlugin)
      const id = newDraftId(Date.now(), 0.5)
      const document = { ...ONTOLOGY, types: ONTOLOGY.types.slice(0, 2), relations: [] }
      yield* knowledge.CreateDraft({ id, document })
      const { session } = yield* knowledge.OpenAuthor({ draft: id })
      const core = yield* coreClient
      yield* core.SendToSession({ id: session, text: "call knowledge_check_ontology {}" })
      const entries = yield* core.WatchSession({ id: session }).pipe(
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
        Stream.runCollect,
        Effect.timeout("20 seconds"),
      )
      assert.include(JSON.stringify(entries), "ontology.json")
      yield* knowledge.SaveOntology({ document, base: null, renames: [], draft: id })
      yield* until(knowledge.WatchDrafts(), (draft) => draft === null)
      const gone = yield* until(knowledge.WatchDraft({ id }), ({ _tag }) => _tag === "Gone")
      assert.deepStrictEqual(gone, { _tag: "Gone", saved: true })
    }),
  )

  it.effect("takes in a session closed as soon as its turn ended, as a run does", () =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const knowledge = yield* pluginClient(KnowledgePlugin)
      const folder = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()
      const workspace = yield* core.AddWorkspace({ path: folder })
      const talk = Effect.gen(function* () {
        const { id } = yield* core.CreateSession({ workspace: workspace.id })
        yield* core.SendToSession({ id, text: "Why is the clock of payments late?" })
        yield* core.WatchSession({ id }).pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
          Stream.runDrain,
        )
        yield* until(core.WatchSessions(), (all) =>
          all.some((one) => one.id === id && one.status === "idle"),
        )
        yield* core.CloseSession({ id, worktree: "keep" })
        return yield* until(knowledge.WatchHome(), ({ inbox }) =>
          inbox.some((one) => one.id === `session:${id}`),
        ).pipe(Effect.timeout("2 seconds"))
      })
      // The ontology saved above is seen a moment after: what was said before is not news.
      const home = yield* Effect.retry(talk, { times: 5 })
      assert.strictEqual(home.inbox.at(-1)?.what, "session")
    }),
  )
})
