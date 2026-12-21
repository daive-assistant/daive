import { defineServerPlugin, Events } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import { AgentsPlugin } from "../shared/plugin.ts"
import { AgentRpcs } from "../shared/rpcs.ts"
import { AgentDrafts } from "./application/AgentDrafts.ts"
import { AgentStore } from "./application/AgentStore.ts"
import { AuthorTools, makeFollowRename, makeOpenAuthor } from "./application/Author.ts"
import { registerAgentKind } from "./application/agentKind.ts"

export { AgentDrafts, draftEntryOf, draftWordsOf } from "./application/AgentDrafts.ts"
export { AgentStore, entryOf, textOf } from "./application/AgentStore.ts"
export { makeAgentKind } from "./application/agentKind.ts"
export * from "./domain/agent.ts"
export * from "./domain/turns.ts"

/** The agents' RPCs: a hand over to the store, the drafts and the author. */
const Handlers = AgentRpcs.toLayer(
  Effect.gen(function* () {
    const store = yield* AgentStore
    const drafts = yield* AgentDrafts
    const openAuthor = yield* makeOpenAuthor
    const followRename = yield* makeFollowRename
    const events = yield* Events
    return AgentRpcs.of({
      WatchAgents: () => store.entries,
      // A rename moves its file: its docked authors follow it.
      SaveAgent: ({ document, previous, base }) =>
        followRename(previous, document, store.save(document, previous, base)),
      DeleteAgent: ({ name }) => store.remove(name),
      WatchAgentDrafts: () => drafts.changes,
      CreateAgentDraft: (input) => drafts.create(input),
      WatchAgentDraft: ({ id }) => drafts.watch(id),
      WriteAgentDraft: ({ id, document, base }) => drafts.write(id, document, base),
      DiscardAgentDraft: ({ id }) => drafts.discard(id),
      PromoteAgentDraft: ({ id, document }) => drafts.promote(id, document),
      ListSubscribableEvents: ({ kinds }) =>
        Effect.map(Stream.runHead(events.kinds), (declared) =>
          Option.getOrElse(declared, () => []).filter(
            (kind) =>
              kind.entity !== undefined && (kinds.includes("*") || kinds.includes(kind.entity)),
          ),
        ),
      OpenAuthor: (input) => openAuthor(input),
    })
  }),
)

/** The `agent` kind of action, for as long as the plugin is loaded. */
const Kind = Layer.effectDiscard(registerAgentKind)

/**
 * The server side of the agents: the files of the project's agents (`<project>/agents/`), the
 * drafts of new ones, the `agent` kind of action and the Author ("Create with Claude"). It registers
 * its kind and the Author's tools through the `Catalog` facet.
 */
export default defineServerPlugin(AgentsPlugin, {
  layer: Layer.mergeAll(Handlers, Kind, AuthorTools).pipe(
    Layer.provideMerge(AgentDrafts.layer),
    Layer.provideMerge(AgentStore.layer),
  ),
})
