import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { ontologyIssues, relationIssues, thingIssues, writtenIssues } from "./check.ts"
import type { Ontology } from "./ontology.ts"

const field = (name: string, type: "string" | "number", required = true) => ({
  name,
  type,
  label: literal(name),
  description: name,
  required,
})

const ONTOLOGY: Ontology = {
  version: 1,
  base: "team-7f3a",
  types: [
    { name: "Service", description: "Something we run.", fields: [field("role", "string")] },
    {
      name: "Pitfall",
      description: "What bites.",
      fields: [field("symptom", "string"), field("hours", "number", false)],
    },
    { name: "Issue", description: "Work to do.", from: ["linear.issue"] },
  ],
  relations: [
    { name: "AFFECTS", description: "Shows in.", from: ["Pitfall"], to: ["Service"] },
    { name: "FOUND_IN", description: "Learned in.", from: ["Pitfall"], to: ["Issue"] },
  ],
}
const placesOf = (issues: ReadonlyArray<{ readonly at?: string }>) => issues.map((one) => one.at)

describe("ontologyIssues", () => {
  it("has nothing to say of a good one", () => {
    assert.deepStrictEqual(ontologyIssues(ONTOLOGY), [])
  })

  it("refuses every name that could be more than a name in a query", () => {
    for (const name of ["Se`rvice", "service", "A B", "A:B", "", "DaiveThing", "A){DETACH"]) {
      const types = [{ name, description: "x" }]
      assert.deepStrictEqual(
        placesOf(ontologyIssues({ ...ONTOLOGY, types, relations: [] })),
        ["types.0.name"],
        name,
      )
    }
    for (const name of ["affects", "A`", "A|B", "CONTRADICTS", "A-B"]) {
      const relations = [{ name, description: "x", from: ["Pitfall"], to: ["Service"] }]
      assert.deepStrictEqual(
        placesOf(ontologyIssues({ ...ONTOLOGY, relations })),
        ["relations.0.name"],
        name,
      )
    }
  })

  it("refuses a field that would take the place of Daive's, or that Neo4j does not hold", () => {
    const types = [
      {
        name: "Service",
        description: "x",
        fields: [
          field("title", "string"),
          field("daive_by", "string"),
          { ...field("owner", "string"), type: { record: { a: "string" } } as const },
        ],
      },
    ]
    assert.deepStrictEqual(placesOf(ontologyIssues({ ...ONTOLOGY, types, relations: [] })), [
      "types.0.fields.0.name",
      "types.0.fields.1.name",
      "types.0.fields.2.type",
    ])
  })

  it("names a relation to a type that is not there, and a kind that has two types", () => {
    const issues = ontologyIssues({
      ...ONTOLOGY,
      types: [...ONTOLOGY.types, { name: "Ticket", description: "x", from: ["linear.issue"] }],
      relations: [{ name: "OWNS", description: "x", from: ["Team"], to: [] }],
    })
    assert.deepStrictEqual(placesOf(issues), ["types.3.from", "relations.0.from", "relations.0.to"])
  })
})

describe("what a thing may be", () => {
  const pitfall = { type: "Pitfall", title: "Retries double the invoice" }

  it("fits with its required fields, whatever the others", () => {
    assert.deepStrictEqual(thingIssues(ONTOLOGY, { ...pitfall, fields: { symptom: "two" } }), [])
  })

  it("does not without one, with one too many, or with one of another type", () => {
    const fields = { hours: "three", colour: "red" }
    assert.deepStrictEqual(placesOf(thingIssues(ONTOLOGY, { ...pitfall, fields })), [
      "fields.colour",
      "fields.symptom",
      "fields.hours",
    ])
  })

  it("is never written for a type that comes from my tools, but fits there", () => {
    const issue = { type: "Issue", title: "ENG-7", fields: {} }
    assert.deepStrictEqual(thingIssues(ONTOLOGY, issue), [])
    assert.deepStrictEqual(placesOf(writtenIssues(ONTOLOGY, issue)), ["type"])
  })
})

describe("a type of mine that comes from my tools since then", () => {
  const thing = { type: "Issue", title: "Written by hand", fields: {} }

  it("no longer fits what was written here, and still fits what is copied", () => {
    assert.deepStrictEqual(placesOf(thingIssues(ONTOLOGY, { ...thing, ofTool: false })), ["type"])
    assert.deepStrictEqual(thingIssues(ONTOLOGY, { ...thing, ofTool: true }), [])
  })
})

describe("relationIssues", () => {
  it("goes only between the types it says, but for a contradiction", () => {
    const of = (name: string, from: string, to: string) =>
      relationIssues(ONTOLOGY, { name, from, to }).map((one) => one.code)
    assert.deepStrictEqual(of("AFFECTS", "Pitfall", "Service"), [])
    assert.deepStrictEqual(of("AFFECTS", "Service", "Pitfall"), ["knowledge.relation.badEnds"])
    assert.deepStrictEqual(of("OWNS", "Service", "Pitfall"), ["knowledge.relation.unknown"])
    assert.deepStrictEqual(of("CONTRADICTS", "Service", "Pitfall"), [])
  })
})
