import { assert, describe, it } from "@effect/vitest"
import { LIMITS } from "../../shared/index.ts"
import type { PlanNode } from "./answer.ts"
import { refusalOfPlan, rowsOf } from "./readOnly.ts"

const plan = (...operators: ReadonlyArray<string>): PlanNode =>
  operators.reduceRight<PlanNode>(
    (under, operatorType) => ({
      operatorType: `${operatorType}@neo4j`,
      arguments: { Details: "n" },
      children: [under],
    }),
    { operatorType: "Argument@neo4j" },
  )
const computing = (details: string): PlanNode => ({
  operatorType: "ProduceResults@neo4j",
  children: [{ operatorType: "Projection@neo4j", arguments: { Details: details } }],
})

describe("a query of Claude's", () => {
  it("runs when its plan only reads the graph", () => {
    const reads = plan("ProduceResults", "Sort", "Filter", "NodeByLabelScan")
    assert.isNull(refusalOfPlan({ queryPlan: reads, queryType: "r" }))
    // A Neo4j that does not say the type of a query yet.
    assert.isNull(refusalOfPlan({ queryPlan: reads }))
  })

  it("is refused without a plan, for its type, or for an operator at any depth", () => {
    assert.isNotNull(refusalOfPlan({ queryType: "r" }))
    assert.isNotNull(refusalOfPlan({ queryPlan: plan("ProduceResults"), queryType: "rw" }))
    for (const operator of [
      "LoadCSV",
      "TerminateTransactions",
      "ShowSettings",
      "ProcedureCall",
      "AdministrationCommand",
      "Create",
      "SetProperty",
      "SetLabels",
      "DetachDelete",
      "MergeInto",
      "TransactionForeach",
      "CreateIndex",
    ]) {
      const refusal = refusalOfPlan({ queryPlan: plan("ProduceResults", "Apply", operator) })
      assert.include(refusal ?? "", operator)
    }
  })
})

describe("what an expression of a query holds", () => {
  const refusalOf = (details: string) =>
    refusalOfPlan({ queryPlan: computing(details), queryType: "r" })

  it("runs when Neo4j computes it by itself", () => {
    for (const details of [
      "getDegree((n)-[:AFFECTS]->()) > 0 AND n.daive_base = $base",
      "date.truncate($autostring_1, date()) AS day, duration.between(a.at, b.at) AS age",
      "vector.similarity.cosine($autolist_2, $autolist_3) AS close",
      "[x IN collect(n) | x.title] AS titles, range($autoint_0, size(n.tags)) AS i",
    ]) {
      assert.isNull(refusalOf(details), details)
    }
  })

  it("is refused for a query inside it, and for a function that is not Neo4j's", () => {
    for (const details of [
      '[x IN $autolist_0 | COLLECT {   LOAD CSV FROM "http://127.0.0.1:1/" AS l   RETURN l AS l }] AS x',
      "all(x IN $autolist_0 WHERE EXISTS {   SHOW SETTINGS   YIELD name   RETURN name AS name })",
      "size([x IN $autolist_0 | count{ CALL db.labels() }]) AS x",
      "apoc.cypher.runFirstColumnMany($autostring_0, {}) AS x",
      "`apoc`.`load`.json($autostring_0) AS x",
      "genai.vector.encode($autostring_0) AS x",
    ]) {
      assert.isNotNull(refusalOf(details), details)
    }
  })

  it("is refused when Neo4j does not write it", () => {
    assert.isNotNull(refusalOfPlan({ queryPlan: { operatorType: "ProduceResults@neo4j" } }))
  })
})

describe("the rows Claude reads", () => {
  it("hold no embedding, however it is called or nested", () => {
    const vector = Array.from({ length: 768 }, () => 0.1)
    const { rows } = rowsOf({
      data: {
        fields: ["n", "v"],
        values: [
          [{ title: "a", daive_embedding: [1], daive_words: "a", of: { v: vector } }, vector],
        ],
      },
    })
    assert.deepStrictEqual(rows, [[{ title: "a", of: { v: null } }, null]])
  })

  it("are bounded, and say that some are left out", () => {
    const row = (text: string) => [text]
    const many = rowsOf({
      data: { fields: ["n"], values: Array.from({ length: LIMITS.rows + 1 }, () => row("a")) },
    })
    assert.deepStrictEqual([many.rows.length, many.cut], [LIMITS.rows, true])
    const long = rowsOf({
      data: { fields: ["n"], values: Array.from({ length: 5 }, () => row("a".repeat(40_000))) },
    })
    assert.deepStrictEqual([long.rows.length, long.cut], [1, true])
    assert.deepStrictEqual(rowsOf({}), { columns: [], rows: [], cut: false })
  })
})
