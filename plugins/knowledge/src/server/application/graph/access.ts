import { Refused, type Text } from "@daive/sdk/contracts"
import {
  type Connection,
  type ConnectionProbe,
  makeConnection,
  type PluginSettings,
  RemoteError,
} from "@daive/sdk/server"
import { Effect, Ref, Semaphore } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import type { BaseState } from "../../../shared/index.ts"
import type { Neo4j, Neo4jConnection } from "../../adapters/neo4j.ts"
import type { Embeddings, EmbeddingsConnection } from "../../adapters/ollama.ts"
import { STATEMENTS, type Statement } from "../../domain/statements.ts"
import { originOf, readEmbeddings, readNeo4j } from "../settings.ts"

/** How long the state of the base may take: past it, a page says that Neo4j does not answer. */
const LOOK = "5 seconds"

/** How the base is reached: my Neo4j as the settings say it, asked by named statements only. */
export interface Access {
  readonly connection: Connection<Neo4jConnection>
  /** One statement on the connection of now, a failure said to me. */
  readonly run: <P extends object, Row>(
    statement: Statement<P, Row>,
    params: P,
  ) => Effect.Effect<ReadonlyArray<Row>, Refused>
  readonly refusedOf: (error: RemoteError) => Refused
  /** The connection now; refused while there is none. */
  readonly connected: Effect.Effect<Neo4jConnection, Refused>
  /** Makes the constraint and the index the base stands on, once per database. */
  readonly ready: Effect.Effect<void, Refused>
  /** What `ready` made may be gone: it looks again next time. */
  readonly doubt: Effect.Effect<void>
  readonly look: Effect.Effect<BaseState>
  /** The database now, and the base `key` in it: what a write was made in. */
  readonly placeOf: (key: string) => Effect.Effect<string, Refused>
}

const UNREACHABLE = new RemoteError({ reason: "unreachable", status: null, code: null })

const placeIn = ({ url, database }: Neo4jConnection) => `${url}/${database}`

const sayFailure = ({ code }: RemoteError): Text | null =>
  code?.includes(".Database.") === true ? M.text("check.wrongDatabase") : null

/** Whether Ollama answers and has the model. */
const modelFact = (
  embeddings: Embeddings,
  asked: EmbeddingsConnection,
): Effect.Effect<ConnectionProbe["facts"][number]> =>
  embeddings.ready(asked).pipe(
    Effect.map((ready) =>
      ready
        ? { label: M.text("check.model"), value: asked.model, tone: "ok" as const }
        : {
            label: M.text("check.noModel", { model: asked.model }),
            value: "",
            tone: "warn" as const,
          },
    ),
    Effect.orElseSucceed(() => ({
      label: M.text("check.noOllama"),
      value: "",
      tone: "warn" as const,
    })),
  )

/** "Test connection": what this Neo4j is, and whether what the base asks of it and of Ollama answers. */
const probeOf =
  (
    neo4j: Neo4j,
    embeddings: Embeddings,
    makeReady: (at: Neo4jConnection) => Effect.Effect<void, RemoteError>,
  ) =>
  (connection: Neo4jConnection): Effect.Effect<ConnectionProbe, RemoteError, PluginSettings> =>
    Effect.gen(function* () {
      const [server] = yield* neo4j.run(connection, STATEMENTS.components, {})
      const unique = yield* Effect.isSuccess(makeReady(connection))
      const compares = yield* Effect.isSuccess(neo4j.run(connection, STATEMENTS.cosine, {}))
      const asked = yield* readEmbeddings
      const model = asked === null ? null : yield* modelFact(embeddings, asked)
      const fact = (label: Text, tone: "ok" | "danger") => ({ label, value: "", tone })
      const version = server?.version ?? ""
      return {
        user: connection.user,
        readOnly: false,
        summary: M.text("check.connected", { version }),
        facts: [
          { label: M.text("check.version"), value: version, tone: "ok" },
          { label: M.text("check.edition"), value: server?.edition ?? "", tone: "neutral" },
          { label: M.text("check.api"), value: "v2", tone: "ok" },
          unique ? fact(M.text("check.unique"), "ok") : fact(M.text("check.notUnique"), "danger"),
          compares
            ? fact(M.text("check.compares"), "ok")
            : fact(M.text("check.notCompares"), "danger"),
          ...(model === null ? [] : [model]),
        ],
      }
    })

export const makeAccess = (parts: { readonly neo4j: Neo4j; readonly embeddings: Embeddings }) =>
  Effect.gen(function* () {
    const { neo4j, embeddings } = parts
    /** The databases the constraint and the index were made in. */
    const made = yield* Ref.make<ReadonlySet<string>>(new Set())
    const making = yield* Semaphore.make(1)

    const makeReady = (at: Neo4jConnection) =>
      making.withPermit(
        Effect.gen(function* () {
          const place = placeIn(at)
          if ((yield* Ref.get(made)).has(place)) return
          yield* neo4j.run(at, STATEMENTS.keyConstraint, {})
          yield* neo4j.run(at, STATEMENTS.wordsIndex, {})
          yield* neo4j.run(at, STATEMENTS.indexesReady, {})
          yield* Ref.update(made, (places) => new Set([...places, place]))
        }),
      )

    const connection = yield* makeConnection({
      service: "Neo4j",
      read: readNeo4j,
      where: ({ url }) => originOf(url),
      probe: probeOf(neo4j, embeddings, makeReady),
      sayFailure,
    })

    const refused = ({ message }: { readonly message: Text }) => new Refused({ message })
    const refusedOf = (error: RemoteError) => refused(connection.failedOf(error))
    const connected = Effect.mapError(connection.current, refused)

    const look: Effect.Effect<BaseState> = Effect.gen(function* () {
      const at = yield* connection.optional
      if (at === null) return { _tag: "NotConnected" as const }
      return yield* neo4j.run(at, STATEMENTS.components, {}).pipe(
        Effect.map(([server]) => ({
          _tag: "Connected" as const,
          version: server?.version ?? "",
          edition: server?.edition ?? "",
        })),
        Effect.mapError((error) => connection.failedOf(error).message),
        Effect.timeoutOrElse({
          duration: LOOK,
          orElse: () => Effect.fail(connection.failedOf(UNREACHABLE).message),
        }),
        Effect.catch((message) => Effect.succeed({ _tag: "Unreachable" as const, message })),
      )
    })

    return {
      connection,
      refusedOf,
      connected,
      run: (statement, params) =>
        Effect.flatMap(connected, (at) =>
          Effect.mapError(neo4j.run(at, statement, params), refusedOf),
        ),
      ready: Effect.flatMap(connected, (at) => Effect.mapError(makeReady(at), refusedOf)),
      doubt: Ref.set(made, new Set()),
      look,
      placeOf: (key) => Effect.map(connected, (at) => `${placeIn(at)}/${key}`),
    } satisfies Access
  })
