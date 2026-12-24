import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { KnowledgePlugin, KnowledgeRpcs } from "../shared/index.ts"
import { makeNeo4j } from "./adapters/neo4j.ts"
import { makeEmbeddings } from "./adapters/ollama.ts"
import { makeAgentSide } from "./application/agent/index.ts"
import { makeBase } from "./application/graph/base.ts"
import { makeHandlers } from "./application/graph/handlers.ts"
import { makeOntologyFile } from "./application/graph/ontologyFile.ts"

/**
 * The plugin's parts, built once: the clients of Neo4j and of the embeddings, the ontology's file,
 * the graph and the one door of its writes, Claude's side (its tools, the inbox, what feeds the
 * base), and what the pages read and write.
 */
const Live = Layer.unwrap(
  Effect.gen(function* () {
    const neo4j = yield* makeNeo4j
    const embeddings = yield* makeEmbeddings
    const file = yield* makeOntologyFile
    const base = yield* makeBase({ neo4j, embeddings, file })
    const agent = yield* makeAgentSide({ file, base })
    const graph = yield* makeHandlers({ file, base, agent })
    return KnowledgeRpcs.toLayer(Effect.succeed({ ...graph, ...agent.handlers }))
  }),
)

export default defineServerPlugin(KnowledgePlugin, { layer: Live })
