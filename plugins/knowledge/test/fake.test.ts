import { randomUUID } from "node:crypto"
import { serveFake } from "@daive/sandbox/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { MODEL, PASSWORD, QUERIES, USER } from "../src/sandbox/fake.ts"
import sandbox from "../src/sandbox/index.ts"
import { embeddingOf } from "../src/sandbox/meaning.ts"
import { Answer } from "../src/server/domain/answer.ts"
import { refusalOfPlan } from "../src/server/domain/readOnly.ts"
import { STATEMENTS, type Statement, type WriteParams } from "../src/server/domain/statements.ts"
import { CLOSE, meant } from "../src/server/domain/words.ts"

/**
 * The sandbox's fake answers as Neo4j does: one same conversation, with every statement of the
 * plugin, sent to the fake and, with `DAIVE_TEST_NEO4J` (`pnpm try:neo4j`), to a real one, whose
 * answers must be the same.
 */
const GIVEN = process.env.DAIVE_TEST_NEO4J

interface Server {
  readonly url: string
  readonly account: string
}

const decode = Schema.decodeUnknownSync(Answer)

const send = async ({ url, account }: Server, body: object, database = "neo4j") => {
  const response = await fetch(`${url}/db/${database}/query/v2`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Basic ${btoa(account)}` },
    body: JSON.stringify(body),
  })
  return { status: response.status, answer: decode(await response.json()) }
}

/** Without what no statement says the order of, nor how close to the last decimal. */
const settled = (value: unknown): unknown =>
  typeof value === "number"
    ? Math.round(value * 1000) / 1000
    : Array.isArray(value)
      ? value.map(settled)
      : value !== null && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value)
              .toSorted(([a], [b]) => (a < b ? -1 : 1))
              .map(([name, one]) => [
                name,
                /labels$/i.test(name) || (Array.isArray(one) && /^(from|to)$/.test(name))
                  ? [...(one as ReadonlyArray<string>)].toSorted()
                  : settled(one),
              ]),
          )
        : value

/** The statements whose rows come in an order that is told. */
const ORDERED = new Set(["judged", "neighbours", "by-meaning", "list"])

/** How much a word counts is Neo4j's own: the fake says which things have it, no more. */
const withoutScore = (row: unknown): unknown => ({ ...(row as object), score: null })

interface Said {
  readonly step: string
  readonly status: number
  readonly code: string | null
  readonly rows: unknown
}

/** The same conversation with `server`: what it answered at each step. */
const conversation = async (server: Server, base: string) => {
  const said: Array<Said> = []
  const names = new Set<string>()

  const run = async <P extends object, Row>(
    step: string,
    statement: Statement<P, Row>,
    params: P,
    access = statement.access,
  ) => {
    names.add(statement.name)
    const { status, answer } = await send(server, {
      statement: statement.cypher(params),
      parameters: params,
      ...(access === "READ" ? { accessMode: "READ" } : {}),
    })
    const { fields, values } = answer.data ?? { fields: [], values: [] }
    const rows = values.map((value) =>
      settled(Object.fromEntries(fields.map((field, at) => [field, value[at]]))),
    )
    const code = answer.errors?.[0]?.code ?? null
    // Every row reads as the plugin reads it.
    if (code === null) for (const row of rows) Schema.decodeUnknownSync(statement.row)(row)
    const kept = statement.name === "by-words" ? rows.map(withoutScore) : rows
    said.push({
      step,
      status,
      code,
      rows:
        code !== null
          ? null
          : ORDERED.has(statement.name)
            ? kept
            : kept.toSorted((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
    })
  }

  /** A query of Claude's: its plan as the plugin judges it, then its rows when it only reads. */
  const ask = async (step: string, cypher: string, parameters: object = {}) => {
    const explained = await send(server, {
      statement: `EXPLAIN ${cypher}`,
      parameters,
      accessMode: "READ",
    })
    const code = explained.answer.errors?.[0]?.code ?? null
    const refused = code !== null || refusalOfPlan(explained.answer) !== null
    const { status, answer } = refused
      ? explained
      : await send(server, { statement: cypher, parameters, accessMode: "READ" })
    said.push({ step, status, code, rows: refused ? "refused" : answer.data })
  }

  const S = STATEMENTS
  const key = (id: string) => `${base}/${id}`
  const node = (
    id: string,
    type: string,
    at: number,
    set: WriteParams["things"][number]["set"],
  ) => ({
    key: key(id),
    was: null,
    type,
    set: { daive_base: base, daive_id: id, daive_at: at, daive_words: `${set.title}`, ...set },
  })
  const nothing: WriteParams = {
    base,
    seen: [],
    links: [],
    cut: [],
    gone: [],
    things: [],
    relations: [],
  }

  await run("the constraint", S.keyConstraint, {})
  await run("the index", S.wordsIndex, {})
  await run("both ready", S.indexesReady, {})
  await run("a write sent as a read", S.probe, {})
  await run("the cosine", S.cosine, {})
  await run("a real write sent as a read", S.write, nothing, "READ")

  const link = (id: string, name: string, from: string, to: string) => ({
    id,
    name,
    from: key(from),
    to: key(to),
    set: { daive_id: id, daive_at: 5, daive_by: "claude" },
  })
  await run("four things and their relations", S.write, {
    ...nothing,
    seen: ["billing", "double", "vat", "issue:7"].map((id) => ({ key: key(id), at: -1 })),
    things: [
      node("billing", "Service", 1, { title: "Billing", owner: "Ada" }),
      node("double", "Pitfall", 3, { title: "Retries double the invoice", text: "Said once." }),
      node("vat", "Decision", 3, { title: "VAT is rounded on each line", status: "accepted" }),
      node("issue:7", "Issue", 2, {
        title: "Round VAT",
        label: "ENG-7",
        url: "https://linear.app/acme/issue/ENG-7",
        daive_target: "7",
        tags: ["Bug", "API"],
      }),
    ],
    relations: [
      link("r1", "AFFECTS", "double", "billing"),
      link("r2", "AFFECTS", "vat", "billing"),
      link("r3", "CONTRADICTS", "double", "vat"),
      link("r4", "FOUND_IN", "vat", "issue:7"),
    ],
  })

  const all = ["billing", "double", "vat", "issue:7"].map(key)
  await run("the things, and one that is not", S.things, { keys: [...all, key("none")] })
  const page = { base, type: null, contradicted: false, written: false, after: 0, end: 50 }
  await run("all, the latest first", S.list, page)
  await run("the second one", S.list, { ...page, after: 1, end: 2 })
  await run("those of a type", S.list, { ...page, type: "Decision" })
  await run("those that contradict", S.list, { ...page, contradicted: true })
  await run("those written", S.list, { ...page, written: true })
  await run("none", S.list, { ...page, type: "Nobody" })
  await run("what the ontology judges", S.judged, { base })
  await run("how many things", S.countThings, { base })
  await run("how many relations", S.countRelations, { base })
  await run("by its id", S.find, { base, end: "double" })
  await run("by its reference", S.find, { base, end: "eng-7" })
  await run("by its address", S.find, { base, end: "https://linear.app/acme/issue/ENG-7" })
  await run("nobody", S.find, { base, end: "ENG-8" })
  await run("around one", S.neighbours, { base, keys: [key("vat")], limit: 10 })
  await run("around one, the first", S.neighbours, { base, keys: [key("vat")], limit: 1 })
  await run("around two", S.neighbours, { base, keys: [key("vat"), key("double")], limit: 10 })
  await run("the relations of one", S.relations, { base, keys: [key("vat")], among: false })
  await run("those among three", S.relations, { base, keys: all.slice(0, 3), among: true })
  await run("two by their ids", S.relationsById, { base, ids: ["r1", "r4", "none"] })

  await run("what has no embedding", S.stale, { base, model: MODEL, limit: 10 })
  await run("without a model, what misses its text", S.stale, { base, model: null, limit: 10 })
  const embedded = (id: string, words: string, had = words) => ({
    key: key(id),
    had,
    words,
    vector: embeddingOf(words),
    model: MODEL,
  })
  await run("embeddings, one of them late", S.embed, {
    rows: [
      embedded("double", "Retries double the invoice\nSaid once.", "Retries double the invoice"),
      embedded("vat", "VAT is rounded on each line"),
      embedded("billing", "Billing", "what it no longer says"),
    ],
  })
  await run("those still without", S.stale, { base, model: MODEL, limit: 10 })
  const meaning = { base, type: null, model: MODEL, limit: 10 }
  await run("by meaning", S.byMeaning, { ...meaning, vector: embeddingOf("facture en double") })
  await run("by meaning, a type", S.byMeaning, {
    ...meaning,
    type: "Decision",
    vector: embeddingOf("facture en double"),
  })
  await run("by meaning, another length", S.byMeaning, { ...meaning, vector: [1, 0] })
  const words = { base, type: null, limit: 10 }
  await run("by a word", S.byWords, { ...words, query: "invoice^2 invoice*" })
  await run("by a reference", S.byWords, { ...words, query: '"eng 7"' })
  await run("by no reference it has", S.byWords, { ...words, query: '"eng 44"' })
  await run("by the start of a word", S.byWords, { ...words, query: "retr^2 retr*" })
  await run("by a word of another type", S.byWords, {
    ...words,
    type: "Decision",
    query: "invoice^2 invoice*",
  })

  await run("a write on what moved", S.write, {
    ...nothing,
    seen: [{ key: key("vat"), at: 2 }],
    things: [node("vat", "Decision", 9, { title: "Never" })],
  })
  await run("a write on what must not be there", S.write, {
    ...nothing,
    seen: [{ key: key("vat"), at: -1 }],
    things: [node("vat", "Decision", 9, { title: "Never" })],
  })
  const linked = (id: string, name: string, from: string, to: string, at: number) => ({
    id,
    name,
    from: key(from),
    to: key(to),
    at,
  })
  const never = [node("vat", "Decision", 9, { title: "Never" })]
  await run("a write on a relation that moved", S.write, {
    ...nothing,
    links: [linked("r2", "AFFECTS", "vat", "billing", 4)],
    things: never,
  })
  await run("one on a relation that is gone", S.write, {
    ...nothing,
    links: [linked("r9", "AFFECTS", "vat", "billing", 5)],
    things: never,
  })
  await run("one on a relation that must not be there", S.write, {
    ...nothing,
    links: [linked("r9", "AFFECTS", "vat", "billing", -1)],
    things: never,
  })
  await run("a thing made twice", S.write, { ...nothing, things: never })
  await run("a removal of what still has a relation", S.write, {
    ...nothing,
    links: [linked("r3", "CONTRADICTS", "double", "vat", 5)],
    cut: ["r3"],
    gone: [key("double")],
    things: [node("vat", "Decision", 9, { title: "Never" })],
  })
  await run("nothing of the three was made", S.list, page)
  await run("nor cut", S.relations, { base, keys: all, among: true })
  await run("a change, a removal, a relation written again", S.write, {
    ...nothing,
    seen: [{ key: key("vat"), at: 3 }],
    links: [
      linked("r1", "AFFECTS", "double", "billing", 5),
      linked("r3", "CONTRADICTS", "double", "vat", 5),
      linked("r2", "AFFECTS", "vat", "billing", 5),
    ],
    cut: ["r1", "r3"],
    gone: [key("double")],
    things: [
      {
        key: key("vat"),
        was: "Decision",
        type: "Pitfall",
        set: { title: "VAT", status: null, daive_words: "VAT", daive_embedded: null },
      },
    ],
    relations: [{ ...link("r2", "AFFECTS", "vat", "billing"), set: { daive_quote: "Said" } }],
  })
  await run("a relation removed and made again", S.write, {
    ...nothing,
    links: [
      linked("r4", "FOUND_IN", "vat", "issue:7", 5),
      linked("r5", "FOUND_IN", "vat", "issue:7", -1),
    ],
    cut: ["r4"],
    relations: [link("r5", "FOUND_IN", "vat", "issue:7")],
  })
  await run("the three that stay", S.list, page)
  await run("and theirs", S.relations, { base, keys: all, among: false })

  await run("a relation of a name the other will take", S.write, {
    ...nothing,
    relations: [link("r6", "TOUCHES", "vat", "billing")],
  })
  await run("two types swap, a relation is renamed", S.rename, {
    base,
    types: [
      { from: "Pitfall", to: "Service" },
      { from: "Service", to: "Pitfall" },
    ],
    relations: [{ from: "AFFECTS", to: "TOUCHES" }],
  })
  await run("the types now", S.countThings, { base })
  await run("the relations now", S.countRelations, { base })
  await run("both of one name", S.relations, { base, keys: [key("vat")], among: false })

  await ask("a query that reads", QUERIES.decisions.cypher, { base })
  await ask("another", QUERIES.pitfallsByService.cypher, { base })
  await ask("a query that writes", "CREATE (n:Nothing) RETURN n")
  await ask("a file of the server", "LOAD CSV FROM 'file:///etc/passwd' AS row RETURN row")
  await ask("its users", "SHOW USERS")
  await ask("a procedure", "CALL db.labels()")
  await ask("no Cypher", "RETRN 1")

  const wrong = { statement: "RETURN 1", parameters: {} }
  for (const [step, at, database] of [
    ["another password", { ...server, account: `${USER}:another-one` }, "neo4j"],
    ["another database", server, "nowhere"],
  ] as const) {
    const { status, answer } = await send(at, wrong, database)
    said.push({ step, status, code: answer.errors?.[0]?.code ?? null, rows: null })
  }
  return { said, names }
}

const withFake = Effect.map(
  serveFake(sandbox),
  ({ url }): Server => ({ url, account: `${USER}:${PASSWORD}` }),
)

describe("the fake Neo4j of the sandbox", () => {
  it.live("answers every statement of the plugin, and refuses what Neo4j refuses", () =>
    Effect.gen(function* () {
      const server = yield* withFake
      const { said, names } = yield* Effect.promise(() => conversation(server, "conformance"))
      const known = Object.values(STATEMENTS).map(({ name }) => name)
      // The version alone differs from one server to another: it is not compared.
      assert.deepStrictEqual(
        known.filter((name) => !names.has(name)),
        ["components"],
      )
      assert.deepStrictEqual(
        said.flatMap(({ step, status, code }) => (code === null ? [] : [[step, status, code]])),
        [
          ["a write sent as a read", 400, "Neo.ClientError.Statement.AccessMode"],
          ["a real write sent as a read", 400, "Neo.ClientError.Statement.AccessMode"],
          ["a write on what moved", 202, "Neo.ClientError.Statement.ArithmeticError"],
          ["a write on what must not be there", 202, "Neo.ClientError.Statement.ArithmeticError"],
          ["a write on a relation that moved", 202, "Neo.ClientError.Statement.ArithmeticError"],
          ["one on a relation that is gone", 202, "Neo.ClientError.Statement.ArithmeticError"],
          [
            "one on a relation that must not be there",
            202,
            "Neo.ClientError.Statement.ArithmeticError",
          ],
          ["a thing made twice", 202, "Neo.ClientError.Schema.ConstraintValidationFailed"],
          [
            "a removal of what still has a relation",
            202,
            "Neo.ClientError.Schema.ConstraintValidationFailed",
          ],
          ["no Cypher", 400, "Neo.ClientError.Statement.SyntaxError"],
          ["another password", 401, "Neo.ClientError.Security.Unauthorized"],
          ["another database", 404, "Neo.ClientError.Database.DatabaseNotFound"],
        ],
      )
    }).pipe(Effect.scoped),
  )

  it.live.skipIf(GIVEN === undefined)("says what a real one says", () =>
    Effect.gen(function* () {
      const given = new URL(GIVEN ?? "")
      const real: Server = {
        url: given.origin,
        account: `${decodeURIComponent(given.username)}:${decodeURIComponent(given.password)}`,
      }
      const base = `fake-${randomUUID().slice(0, 8)}`
      yield* Effect.addFinalizer(() =>
        Effect.promise(() =>
          send(real, {
            statement: "MATCH (n:DaiveThing {daive_base: $base}) DETACH DELETE n",
            parameters: { base },
          }),
        ),
      )
      const fake = yield* withFake
      const [told, expected] = yield* Effect.promise(() =>
        Promise.all([conversation(fake, base), conversation(real, base)]),
      )
      assert.deepStrictEqual(told.said, expected.said)
    }).pipe(Effect.scoped),
  )
})

describe("the fake embeddings", () => {
  const cosine = (a: string, b: string) => {
    const [one, other] = [embeddingOf(a), embeddingOf(b)]
    return one.reduce((sum, value, at) => sum + value * (other[at] ?? 0), 0)
  }

  it("brings together what says the same, in English or in French", () => {
    const invoice = "Retries double the invoice\nThe bank sends a webhook again."
    const others = ["Excel breaks the accents of a CSV", "An empty file is imported as a success"]
    const ranked = [invoice, ...others]
      .map((id) => ({ id, score: cosine("facture en double", id) }))
      .toSorted((a, b) => b.score - a.score)
    assert.deepStrictEqual(
      meant(ranked).map(({ id }) => id),
      [invoice],
    )
    assert.isAbove(cosine("Retries double the invoice", "The bill is doubled on a retry"), CLOSE)
  })
})
