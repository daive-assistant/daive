import type { Catalog, PluginContext, PluginFiles } from "@daive/sdk/server"
import { PluginSettings } from "@daive/sdk/server"
import { Effect, type FileSystem, type Path, PubSub, Queue, Ref, type Scope, Stream } from "effect"
import { KnowledgePlugin } from "../../../shared/index.ts"
import type { Neo4j } from "../../adapters/neo4j.ts"
import type { Embeddings } from "../../adapters/ollama.ts"
import type { Base, OntologyFile } from "../../ports.ts"
import { makeEnglish } from "../agent/english.ts"
import { originOf } from "../settings.ts"
import { makeAccess } from "./access.ts"
import { makeJournal } from "./journal.ts"
import { keepBase, NOTHING_FOLLOWED } from "./keeping.ts"
import { makeQuery } from "./query.ts"
import { makeReads } from "./reads.ts"
import { makeWrites } from "./writes.ts"

/** How often the base is looked at while somebody looks at a page. */
export const LOOKED_AT = "30 seconds"

/** The graph in the person's Neo4j: its reads, the one door of its writes, and what keeps it up to date. */
export const makeBase = (parts: {
  readonly neo4j: Neo4j
  readonly embeddings: Embeddings
  readonly file: OntologyFile
}): Effect.Effect<
  Base,
  never,
  | Catalog
  | PluginContext
  | PluginFiles
  | PluginSettings
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope
> =>
  Effect.gen(function* () {
    const { neo4j, embeddings, file } = parts
    const settings = yield* PluginSettings
    const english = makeEnglish()
    const access = yield* makeAccess({ neo4j, embeddings })
    const journal = yield* makeJournal
    const reads = yield* makeReads({ access, file, embeddings })

    const told = yield* PubSub.sliding<void>(16)
    const bell = yield* Queue.sliding<void>(1)
    const tell = Effect.andThen(reads.changed, PubSub.publish(told, undefined))
    const followed = yield* Ref.make(NOTHING_FOLLOWED)
    const writes = yield* makeWrites({
      access,
      neo4j,
      file,
      journal,
      reads,
      english,
      changed: Effect.andThen(tell, Queue.offer(bell, undefined)),
      restored: Ref.set(followed, NOTHING_FOLLOWED),
    })
    yield* keepBase({ access, file, embeddings, reads, writes, followed, bell, changed: tell })

    // Another Neo4j, or another ontology: everything said of the base is said again.
    const elsewhere = Stream.merge(
      access.connection.changes,
      Stream.map(Stream.drop(file.changes, 1), () => undefined),
    )
    yield* elsewhere.pipe(
      Stream.runForEach(() => Effect.andThen(reads.changed, Queue.offer(bell, undefined))),
      Effect.forkScoped,
    )

    const state = yield* Stream.merge(Stream.tick(LOOKED_AT), access.connection.changes).pipe(
      Stream.mapEffect(() => access.look),
      Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      Stream.share({ capacity: 1, strategy: "sliding", replay: 1 }),
    )

    const NOTHING = { counts: {}, latest: [], contradictions: 0, misfits: 0 }
    const batches = Effect.gen(function* () {
      const { base } = yield* file.usable
      const all = yield* journal.at(yield* access.placeOf(base))
      return all.map(({ batch }) => batch)
    }).pipe(Effect.orElseSucceed(() => []))
    const home = Effect.gen(function* () {
      const now = yield* access.look
      const held = { batches: yield* batches, meaning: yield* reads.meaning }
      if (now._tag !== "Connected") return { state: now, ...NOTHING, ...held }
      // Without an ontology, nothing of the base can be read: the page says what to do first.
      const overview = yield* Effect.orElseSucceed(reads.overview, () => NOTHING)
      return { state: now, ...overview, ...held }
    }).pipe(Effect.withSpan("knowledge.Base.home"))

    return {
      state,
      origin: Effect.map(settings.read(KnowledgePlugin.settings), ({ url }) => originOf(url)),
      changes: Stream.merge(Stream.fromPubSub(told), elsewhere),
      home,
      counts: reads.counts,
      search: reads.search,
      list: reads.list,
      find: reads.find,
      thing: reads.thing,
      page: reads.page,
      around: reads.around,
      goingWith: reads.goingWith,
      query: yield* makeQuery({ access, neo4j, file, english }),
      known: reads.known,
      close: reads.close,
      write: writes.write,
      undo: writes.undo,
      preview: reads.preview,
      rename: writes.rename,
    }
  })
