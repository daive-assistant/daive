import type { SecretHandle } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Tracer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { makeNeo4j, mayHaveWritten, type Neo4jConnection } from "../src/server/adapters/neo4j.ts"
import { makeEmbeddings } from "../src/server/adapters/ollama.ts"
import { STATEMENTS } from "../src/server/domain/statements.ts"

/** What leaves for Neo4j and Ollama, and what is said of their answers. */

const connection: Neo4jConnection = {
  url: "http://127.0.0.1:1",
  database: "neo4j",
  user: "me",
  password: { _tag: "SecretHandle", name: "password", placeholder: "{{password}}" } as SecretHandle,
}
const SECRET = "the title of a thing"

interface Sent {
  readonly url: string
  readonly authorization: string | undefined
  readonly body: string
}

/** A server that answers `answers`, one after the other, then the last one again. */
const serverOf = (...answers: ReadonlyArray<readonly [status: number, body: unknown]>) => {
  const sent: Array<Sent> = []
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const { body } = request
      const [status, answer] = answers[Math.min(sent.length, answers.length - 1)] ?? [500, {}]
      sent.push({
        url: request.url,
        authorization: request.headers.authorization,
        body: body._tag === "Uint8Array" ? new TextDecoder().decode(body.body) : "",
      })
      return HttpClientResponse.fromWeb(
        request,
        new Response(typeof answer === "string" ? answer : JSON.stringify(answer), { status }),
      )
    }),
  )
  return { sent, layer: Effect.provideService(HttpClient.HttpClient, client) }
}
const failure = (code: string) => ({ errors: [{ code, message: `about ${SECRET}` }] })
const WRITE = { base: "b", seen: [], links: [], cut: [], gone: [], things: [], relations: [] }

describe("the client of Neo4j", () => {
  it.live("names the password, never holds it, and reads in the mode that refuses a write", () =>
    Effect.gen(function* () {
      const { sent, layer } = serverOf([
        202,
        { data: { fields: ["version", "edition"], values: [["2026.11.0", "community"]] } },
      ])
      const neo4j = yield* layer(makeNeo4j)
      assert.deepStrictEqual(yield* neo4j.run(connection, STATEMENTS.components, {}), [
        { version: "2026.11.0", edition: "community" },
      ])
      assert.strictEqual(sent[0]?.url, "http://127.0.0.1:1/db/neo4j/query/v2")
      assert.strictEqual(sent[0]?.authorization, "Basic me:{{password}}")
      assert.strictEqual(JSON.parse(sent[0]?.body ?? "{}").accessMode, "READ")
    }),
  )

  it.live("reads the errors of an answer that says it went well", () =>
    Effect.gen(function* () {
      const { layer } = serverOf([202, failure("Neo.ClientError.Statement.ArithmeticError")])
      const neo4j = yield* layer(makeNeo4j)
      const error = yield* Effect.flip(neo4j.run(connection, STATEMENTS.write, WRITE))
      assert.strictEqual(error.code, "Neo.ClientError.Statement.ArithmeticError")
      assert.isFalse(mayHaveWritten(error))
    }),
  )

  it.live("tries a read again, a write never", () =>
    Effect.gen(function* () {
      const read = serverOf([503, "busy"], [200, { data: { fields: ["one"], values: [[1]] } }])
      const reading = yield* read.layer(makeNeo4j)
      yield* reading.run(connection, STATEMENTS.cosine, {})
      assert.strictEqual(read.sent.length, 2)
      const written = serverOf([503, "busy"])
      const writing = yield* written.layer(makeNeo4j)
      const error = yield* Effect.flip(writing.run(connection, STATEMENTS.write, WRITE))
      assert.strictEqual(written.sent.length, 1)
      assert.isTrue(mayHaveWritten(error))
    }),
  )

  it.live("puts no word of the base, no value and no secret in a trace or an error", () =>
    Effect.gen(function* () {
      const spans: Array<Tracer.Span> = []
      const tracer = Tracer.make({
        span: (options) => {
          const span = new Tracer.NativeSpan(options)
          spans.push(span)
          return span
        },
      })
      const { layer } = serverOf([400, failure("Neo.ClientError.Statement.SyntaxError")])
      const neo4j = yield* layer(makeNeo4j)
      const error = yield* Effect.flip(
        neo4j.run(connection, STATEMENTS.find, { base: "b", end: SECRET }),
      ).pipe(Effect.withTracer(tracer))
      yield* neo4j.ask(connection, SECRET, { base: "b" }, true).pipe(Effect.withTracer(tracer))
      const said = JSON.stringify([
        { ...error, message: error.message },
        spans.map((span) => [span.name, [...span.attributes]]),
      ])
      assert.isAbove(spans.length, 1)
      assert.notInclude(said, SECRET)
      assert.notInclude(said, "{{password}}")
    }),
  )

  it.live("sends nothing for a user that would change the header", () =>
    Effect.gen(function* () {
      const { sent, layer } = serverOf([200, {}])
      const neo4j = yield* layer(makeNeo4j)
      for (const user of ["me:x", "{{token}}", " me", "me\n"]) {
        yield* Effect.flip(neo4j.run({ ...connection, user }, STATEMENTS.components, {}))
      }
      assert.strictEqual(sent.length, 0)
    }),
  )
})

describe("the client of Ollama", () => {
  const ollama = { url: "http://127.0.0.1:1", model: "embeddinggemma" }

  it.live("gives an embedding per text, or fails", () =>
    Effect.gen(function* () {
      const { layer } = serverOf([200, { embeddings: [[1, 0]] }])
      const embeddings = yield* layer(makeEmbeddings)
      assert.deepStrictEqual(yield* embeddings.of(ollama, ["a"]), [[1, 0]])
      yield* Effect.flip(embeddings.of(ollama, ["a", "b"]))
    }),
  )

  it.live("knows a model with or without its tag", () =>
    Effect.gen(function* () {
      const { layer } = serverOf([200, { models: [{ name: "embeddinggemma:latest" }] }])
      const embeddings = yield* layer(makeEmbeddings)
      assert.isTrue(yield* embeddings.ready(ollama))
      assert.isTrue(yield* embeddings.ready({ ...ollama, model: "embeddinggemma:latest" }))
      assert.isFalse(yield* embeddings.ready({ ...ollama, model: "bge-m3" }))
    }),
  )
})
