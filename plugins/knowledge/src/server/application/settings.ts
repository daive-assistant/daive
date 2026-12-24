import { PluginSettings } from "@daive/sdk/server"
import { Effect } from "effect"
import { KnowledgePlugin } from "../../shared/index.ts"
import type { Neo4jConnection } from "../adapters/neo4j.ts"
import type { EmbeddingsConnection } from "../adapters/ollama.ts"

const trimmed = (url: string) => url.trim().replace(/\/+$/, "")

/** The origin of `url`, or what was written when it is no address. */
export const originOf = (url: string): string =>
  URL.canParse(url) ? new URL(url).origin : trimmed(url)

/**
 * Where my Neo4j is and as whom, or `null` while there is no password. The password is a name: the
 * vault alone has its value.
 */
export const readNeo4j: Effect.Effect<Neo4jConnection | null, never, PluginSettings> = Effect.gen(
  function* () {
    const settings = yield* PluginSettings
    const { url, database, user } = yield* settings.read(KnowledgePlugin.settings)
    const password = yield* settings.secret(KnowledgePlugin.settings.password)
    return password === null ? null : { url: trimmed(url), database, user, password }
  },
)

/** Where the embeddings come from, or `null` when I left the address or the model out. */
export const readEmbeddings: Effect.Effect<EmbeddingsConnection | null, never, PluginSettings> =
  Effect.gen(function* () {
    const { embeddingsUrl, embeddingsModel } = yield* (yield* PluginSettings).read(
      KnowledgePlugin.settings,
    )
    const url = trimmed(embeddingsUrl)
    const model = embeddingsModel.trim()
    return url === "" || model === "" ? null : { url, model }
  })
