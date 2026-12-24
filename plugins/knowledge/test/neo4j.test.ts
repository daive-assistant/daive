import type { SecretHandle } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { makeNeo4j, type Neo4j, type Neo4jConnection } from "../src/server/adapters/neo4j.ts"
import { type Embeddings, makeEmbeddings } from "../src/server/adapters/ollama.ts"
import { refusalOfPlan } from "../src/server/domain/readOnly.ts"
import { type Props, STATEMENTS } from "../src/server/domain/statements.ts"
import { graphScenarios } from "./fixtures/graphScenarios.ts"
import { changes, graphWorld, ME, newThing } from "./fixtures/graphWorld.ts"

/**
 * The statements and the rules of the graph on a real Neo4j, never in a usual run. In
 * `plugins/knowledge`, with a Neo4j whose data may be lost (each test takes away what it made):
 *
 *     DAIVE_TEST_NEO4J=http://neo4j:<password>@127.0.0.1:7474 pnpm try:neo4j
 *
 * With `DAIVE_TEST_OLLAMA=http://127.0.0.1:11434`, the embeddings are embeddinggemma's. The script
 * runs `graphPlugin.test.ts` too, which writes there through the vault.
 */
const GIVEN = process.env.DAIVE_TEST_NEO4J
const OLLAMA = process.env.DAIVE_TEST_OLLAMA

const given = new URL(GIVEN ?? "http://neo4j:none@127.0.0.1:1")
const connection: Neo4jConnection = {
  url: given.origin,
  database: "neo4j",
  user: decodeURIComponent(given.username),
  password: {
    _tag: "SecretHandle",
    name: "password",
    placeholder: decodeURIComponent(given.password),
  } as SecretHandle,
}

/** What the vault does of a Basic account as the plugin writes it: base64, as it leaves. */
const asTheVault = Layer.effect(
  HttpClient.HttpClient,
  Effect.map(
    HttpClient.HttpClient,
    HttpClient.mapRequest((request) => {
      const [scheme, account] = (request.headers.authorization ?? "").split(/ (.*)/)
      return scheme !== "Basic" || account === undefined
        ? request
        : HttpClientRequest.setHeader(request, "authorization", `Basic ${btoa(account)}`)
    }),
  ),
).pipe(Layer.provide(FetchHttpClient.layer))

/** Every statement sent by the tests, by name. */
const sent = new Set<string>()
const neo4j: Effect.Effect<Neo4j> = Effect.map(
  Effect.provide(makeNeo4j, asTheVault),
  ({ run, ask }) => ({
    ask,
    run: (at, statement, params) =>
      Effect.suspend(() => {
        sent.add(statement.name)
        return run(at, statement, params)
      }),
  }),
)
const embeddings: Effect.Effect<Embeddings> = Effect.provide(makeEmbeddings, asTheVault)

/** A hand in the database: what I would write in Neo4j Browser. */
const byHand = (statement: string, parameters: object) =>
  Effect.promise(async () => {
    const answer = await fetch(`${given.origin}/db/neo4j/query/v2`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${btoa(`${connection.user}:${connection.password.placeholder}`)}`,
      },
      body: JSON.stringify({ statement, parameters }),
    })
    const { errors = [], data } = (await answer.json()) as {
      errors?: ReadonlyArray<{ code: string }>
      data?: { values: ReadonlyArray<ReadonlyArray<unknown>> }
    }
    assert.deepStrictEqual(errors, [])
    return data?.values ?? []
  })

const placeOf = (key: string) =>
  Effect.gen(function* () {
    yield* Effect.addFinalizer(() =>
      byHand("MATCH (n:DaiveThing) WHERE n.daive_base STARTS WITH $key DETACH DELETE n", { key }),
    )
    return {
      neo4j,
      connected: {
        url: connection.url,
        user: connection.user,
        password: connection.password.placeholder,
        ...(OLLAMA === undefined
          ? {}
          : { embeddings: { service: yield* embeddings, url: OLLAMA } }),
      },
      hand: (at: string, props: Props) =>
        Effect.asVoid(
          byHand("MATCH (n:DaiveThing {daive_key: $at}) SET n += $props", { at, props }),
        ),
      said: {
        once: "Retries charge the card twice",
        again: "Retries bill the card two times",
        other: "Deploys are slow on Fridays",
      },
    }
  })

describe.skipIf(GIVEN === undefined)("on a real Neo4j", () => {
  graphScenarios("the graph", placeOf)

  const start = (name: string) =>
    Effect.gen(function* () {
      const key = `test-${name}-${Date.now().toString(36)}`
      const place = yield* placeOf(key)
      return {
        key,
        client: yield* neo4j,
        ...(yield* graphWorld(key, place.neo4j, place.connected)),
      }
    })

  it.live("runs a query that reads, and refuses every other before it runs", () =>
    Effect.gen(function* () {
      const { base, key } = yield* start("query")
      yield* base.write(ME, changes({ things: [newThing("Service", "Payment")] }))
      const read = yield* base.query(
        "MATCH (n:Service {daive_base: $base}) RETURN n.title AS title",
      )
      assert.deepStrictEqual(read, { columns: ["title"], rows: [["Payment"]], cut: false })
      // A thing whole, without what a search finds it by.
      const whole = yield* base.query("MATCH (n:Service {daive_base: $base}) RETURN n")
      assert.notInclude(JSON.stringify(whole), "daive_words")
      assert.notInclude(JSON.stringify(whole), "daive_embedding")
      // The queries inside an expression that Neo4j plans on their own.
      const linked = yield* base.query(
        "MATCH (n:Service {daive_base: $base}) WHERE NOT EXISTS { (n)-[:AFFECTS]->() } RETURN COUNT { (n)--() } AS links, date.truncate('day', datetime({epochMillis: n.daive_at})) IS NULL AS never",
      )
      assert.deepStrictEqual(linked.rows, [[0, false]])
      const many = yield* base.query("UNWIND range(1, 5000) AS n RETURN n")
      assert.isTrue(many.cut)

      for (const query of [
        "CREATE (n:Service) RETURN n",
        "MATCH (n:DaiveThing {daive_base: $base}) SET n.title = 'x' RETURN n",
        "MATCH (n:DaiveThing {daive_base: $base}) DETACH DELETE n",
        "UNWIND [1] AS x CALL (x) { CREATE (:Service) } RETURN x",
        "UNWIND [1] AS x CALL (x) { MERGE (:Service) } IN TRANSACTIONS RETURN x",
        "LOAD CSV FROM 'file:///etc/passwd' AS line RETURN line",
        "\\u004cOAD CSV FROM 'http://127.0.0.1:1/x' AS line RETURN line",
        "SHOW TRANSACTIONS",
        "SHOW SETTINGS YIELD name RETURN name",
        "TERMINATE TRANSACTIONS 'neo4j-transaction-1'",
        "CALL dbms.components() YIELD name RETURN name",
        "CALL db.labels()",
        "CREATE INDEX nothing FOR (n:Nothing) ON (n.x)",
        "SHOW USERS",
        "RETURN [x IN [1] | COLLECT { LOAD CSV FROM 'http://127.0.0.1:1/x' AS l RETURN l }] AS x",
        "RETURN reduce(a = [], x IN [1] | a + COLLECT { SHOW SETTINGS YIELD name RETURN name }) AS x",
        "RETURN [x IN [1] | COLLECT { CALL db.labels() YIELD label RETURN label }] AS x",
        "MATCH (n) WHERE all(x IN [1] WHERE EXISTS { TERMINATE TRANSACTIONS 'neo4j-transaction-1' YIELD message RETURN message }) RETURN n",
        "MATCH (n) RETURN n ORDER BY [x IN [1] | COLLECT { LOAD CSV FROM 'http://127.0.0.1:1/x' AS l RETURN l }]",
        "MATCH (a) ((x)-[r]->(y) WHERE x.k = [z IN [1] | COLLECT { LOAD CSV FROM 'http://127.0.0.1:1/x' AS l RETURN l }]){1,3} (b) RETURN b",
        "PROFILE MATCH (n) RETURN n",
        "MATCH (n) RETURN n; MATCH (m) RETURN m",
        "",
      ]) {
        const { reason } = yield* Effect.flip(base.query(query))
        assert.isAbove(reason.length, 10, query)
      }
      assert.deepStrictEqual((yield* base.counts).types, { Service: 1 })
      const [left] = yield* byHand("MATCH (n:DaiveProbe) RETURN count(n)", {})
      assert.deepStrictEqual(left, [0])

      // What fails as it runs is told by its code, never with what the base holds.
      const failed = yield* Effect.flip(
        base.query("MATCH (n:DaiveThing {daive_base: $base}) RETURN toInteger(size(n.title)) / 0"),
      )
      assert.include(failed.reason, "ArithmeticError")
      assert.notInclude(failed.reason, "Payment")
      assert.notInclude(failed.reason, key)
    }),
  )

  it.live("gives up a query that takes too long", () =>
    Effect.gen(function* () {
      const { base } = yield* start("slow")
      const { reason } = yield* Effect.flip(
        base.query(
          "UNWIND range(1, 100000) AS a UNWIND range(1, 1000000) AS b WITH a, b WHERE a * b = -1 RETURN count(*)",
        ),
      )
      assert.include(reason, "seconds")
    }),
  )

  it.live("writes nothing when what the write stands on moved, or is still linked", () =>
    Effect.gen(function* () {
      const { base, client, key } = yield* start("guard")
      const { ids } = yield* base.write(
        ME,
        changes({
          things: [
            newThing("Pitfall", "Slow", { as: "$1" }),
            newThing("Service", "Pay", { as: "$2" }),
          ],
          relations: [{ name: "AFFECTS", from: { as: "$1" }, to: { as: "$2" }, quote: null }],
        }),
      )
      const at = `${key}/${ids[0]}`
      const params = {
        base: key,
        seen: [],
        links: [],
        cut: [],
        gone: [],
        things: [],
        relations: [],
      }
      const moved = yield* Effect.flip(
        client.run(connection, STATEMENTS.write, { ...params, seen: [{ key: at, at: 1 }] }),
      )
      assert.strictEqual(moved.code, "Neo.ClientError.Statement.ArithmeticError")
      const linked = yield* Effect.flip(
        client.run(connection, STATEMENTS.write, { ...params, gone: [at] }),
      )
      assert.strictEqual(linked.code, "Neo.ClientError.Schema.ConstraintValidationFailed")
      assert.deepStrictEqual((yield* base.counts).types, { Pitfall: 1, Service: 1 })
    }),
  )

  it.live("says a wrong password and an unknown database by their codes", () =>
    Effect.gen(function* () {
      const client = yield* neo4j
      const wrong = { ...connection.password, placeholder: "wrong" } as SecretHandle
      const refused = yield* Effect.flip(
        client.run({ ...connection, password: wrong }, STATEMENTS.components, {}),
      )
      assert.strictEqual(refused.reason, "refused")
      assert.notInclude(JSON.stringify(refused), "wrong")
      const missing = yield* Effect.flip(
        client.run({ ...connection, database: "nowhere" }, STATEMENTS.components, {}),
      )
      assert.strictEqual(missing.reason, "missing")
    }),
  )

  it.live("has run every statement", () =>
    Effect.gen(function* () {
      const client = yield* neo4j
      yield* client.run(connection, STATEMENTS.cosine, {})
      const plan = yield* client.ask(connection, "RETURN 1", {}, true)
      assert.isNull(refusalOfPlan(plan))
      assert.deepStrictEqual(
        Object.values(STATEMENTS)
          .map(({ name }) => name)
          .filter((name) => !sent.has(name)),
        [],
      )
    }),
  )
})
