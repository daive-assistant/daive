import { defineServerPlugin, makeConnection } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { NotionPlugin, NotionRpcs } from "../shared/index.ts"
import { makeNotionApi } from "./adapters/rest.ts"
import { makeDrifts } from "./application/drift.ts"
import { makeFollows } from "./application/follows.ts"
import { registerKind } from "./application/kind.ts"
import { makeNotes } from "./application/notes.ts"
import { registerOperations } from "./application/operations.ts"
import { makePages } from "./application/pages.ts"
import { probe, readConnection, sayFailure } from "./application/settings.ts"
import { makeShown } from "./application/shown.ts"
import { makeSources } from "./application/sources.ts"
import { makeState } from "./application/state.ts"
import { registerTools } from "./application/tools.ts"
import { makeWork } from "./application/work.ts"
import { makeWriter } from "./application/writer.ts"

/**
 * The plugin's parts, built once, each from those before it: the client of Notion's API and the
 * connection with its "Test connection"; the work Daive does on each page; what I follow; what is
 * shown to Claude; what changed since it read; the copy in the store; what the pages show; the
 * kind of the catalog and the tools of a session, which read; the one door of the writes, the
 * operations and my notes, which go through it; and the RPCs, which only hand over.
 */
const Live = Layer.unwrap(
  Effect.gen(function* () {
    const api = yield* makeNotionApi
    const connection = yield* makeConnection({
      service: "Notion",
      read: readConnection,
      where: (notion) => new URL(notion.url).host,
      probe: probe(api),
      sayFailure,
    })
    const work = yield* makeWork
    const follows = yield* makeFollows({ api, connection })
    const shown = yield* makeShown({ follows, work })
    const drifts = yield* makeDrifts({ follows, shown, work })
    const sources = yield* makeSources({ api, connection, follows, shown, work, drifts })
    const pages = yield* makePages({ api, connection, follows, shown, work, drifts, sources })
    yield* registerKind({ follows, shown, sources, pages, drifts })
    yield* registerTools({ api, connection, follows, shown, sources, pages, drifts })
    const writer = yield* makeWriter({ api, connection, follows, shown, sources, drifts })
    yield* registerOperations({ follows, shown, sources, pages, writer })
    const notes = yield* makeNotes({ follows, writer })
    const state = yield* makeState({ connection, follows, shown, sources, drifts, notes })
    return NotionRpcs.toLayer(
      Effect.succeed({
        WatchNotion: () => state,
        LookAtAddress: (input) => follows.look(input),
        SaveFollow: (input) => follows.save(input),
        RemoveFollow: ({ id }) => follows.remove(id),
        WatchPages: (query) => pages.list(query),
        OpenPage: ({ id }) => pages.open(id),
        ClosePage: ({ id }) => pages.close(id),
        WatchPage: ({ id }) => pages.watch(id),
        SaveNoteDraft: (input) => notes.save(input),
        SendNote: ({ id, again }) => notes.send(id, again === true),
        DropNote: ({ id }) => notes.drop(id),
        DismissDrift: ({ id }) => drifts.dismiss(id),
      }),
    )
  }),
)

export default defineServerPlugin(NotionPlugin, { layer: Live })
