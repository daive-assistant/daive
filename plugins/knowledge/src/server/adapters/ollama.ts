import { decodeRemote, failOnStatus, RemoteError, sendRemote } from "@daive/sdk/server"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"

/** Where the embeddings come from, and by which model. */
export interface EmbeddingsConnection {
  readonly url: string
  readonly model: string
}

/** What a text is compared by: past it, a model reads nothing more. */
const TEXT_READ = 6_000

const Embedded = Schema.Struct({ embeddings: Schema.Array(Schema.Array(Schema.Number)) })
const Models = Schema.Struct({ models: Schema.Array(Schema.Struct({ name: Schema.String })) })

/** The embeddings of texts, by an Ollama: the one file that speaks to it. It has no secret. */
export interface Embeddings {
  /** One embedding per text, in order. */
  readonly of: (
    connection: EmbeddingsConnection,
    texts: ReadonlyArray<string>,
  ) => Effect.Effect<ReadonlyArray<ReadonlyArray<number>>, RemoteError>
  /** Whether it answers and has the model, which is not loaded for it. */
  readonly ready: (connection: EmbeddingsConnection) => Effect.Effect<boolean, RemoteError>
}

export const makeEmbeddings: Effect.Effect<Embeddings, never, HttpClient.HttpClient> = Effect.gen(
  function* () {
    const client = yield* HttpClient.HttpClient
    return {
      of: ({ url, model }, texts) =>
        Effect.gen(function* () {
          const { embeddings } = yield* sendRemote(
            client,
            HttpClientRequest.post(`${url}/api/embed`, { acceptJson: true }).pipe(
              HttpClientRequest.bodyJsonUnsafe({
                model,
                input: texts.map((text) => text.slice(0, TEXT_READ)),
              }),
            ),
          ).pipe(Effect.flatMap(failOnStatus), Effect.flatMap(decodeRemote(Embedded)))
          return embeddings.length === texts.length && embeddings.every((one) => one.length > 0)
            ? embeddings
            : yield* new RemoteError({ reason: "unexpected", status: 200, code: null })
        }).pipe(
          Effect.withSpan("knowledge.Embeddings.of", { attributes: { texts: texts.length } }),
        ),
      ready: ({ url, model }) =>
        sendRemote(client, HttpClientRequest.get(`${url}/api/tags`, { acceptJson: true })).pipe(
          Effect.flatMap(failOnStatus),
          Effect.flatMap(decodeRemote(Models)),
          Effect.map(({ models }) =>
            models.some(({ name }) => name === model || name === `${model}:latest`),
          ),
          Effect.withSpan("knowledge.Embeddings.ready"),
        ),
    }
  },
)
