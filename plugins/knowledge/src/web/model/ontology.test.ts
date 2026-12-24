import { describe, expect, it } from "@effect/vitest"
import { BASE_ID, type Ontology, ontologyIssues } from "../../shared/index.ts"
import {
  aboutOf,
  addField,
  addType,
  became,
  comesFrom,
  draftOf,
  drawingOf,
  fatesOf,
  firstOntology,
  freeName,
  heldRenames,
  isDirty,
  issuesOf,
  nameChangeOf,
  newNamesOf,
  relationNameOf,
  remove,
  rename,
  setType,
  take,
  typeNameOf,
} from "./ontology.ts"

const ONTOLOGY: Ontology = {
  version: 1,
  base: "team-7f3a",
  types: [
    { name: "Service", description: "Something we run." },
    { name: "Pitfall", description: "What bites." },
    { name: "Issue", description: "Work to do.", from: ["linear.issue"] },
  ],
  relations: [
    { name: "AFFECTS", description: "It shows there.", from: ["Pitfall"], to: ["Service"] },
    {
      name: "FOUND_IN",
      description: "Learned there.",
      from: ["Pitfall"],
      to: ["Issue", "Service"],
    },
  ],
}
const DRAFT = draftOf(ONTOLOGY, "d1")
const SERVICE = { what: "type", name: "Service" } as const

describe("the ontology in its editor", () => {
  it("starts with a key of its own, that is one", () => {
    for (const random of [0, 0.5, 0.123456789, 0.999999]) {
      expect(firstOntology(random).base).toMatch(BASE_ID)
    }
    expect(ontologyIssues(firstOntology(0.3))).toEqual([])
  })

  it("makes a name of what I type", () => {
    expect(typeNameOf("merge request")).toBe("MergeRequest")
    expect(typeNameOf("  2 décisions")).toBe("Decisions")
    expect(typeNameOf("Service")).toBe("Service")
    expect(typeNameOf("!")).toBe("")
    expect(relationNameOf("found in ")).toBe("FOUND_IN")
    expect(relationNameOf("1st")).toBe("ST")
    expect(freeName(ONTOLOGY, "type", "Service")).toBe("Service2")
  })

  it("renames a type everywhere, and says it once whatever the way", () => {
    const once = rename(DRAFT, SERVICE, "App")
    expect(once.document.relations.map((one) => one.to)).toEqual([["App"], ["Issue", "App"]])
    expect(once.renames).toEqual([{ what: "type", from: "Service", to: "App" }])
    const twice = rename(once, { what: "type", name: "App" }, "Component")
    expect(twice.renames).toEqual([{ what: "type", from: "Service", to: "Component" }])
    const back = rename(twice, { what: "type", name: "Component" }, "Service")
    expect(back.renames).toEqual([])
    expect(isDirty(back)).toBe(false)
  })

  it("never gives a name something has", () => {
    expect(rename(DRAFT, SERVICE, "Pitfall")).toBe(DRAFT)
    expect(rename(DRAFT, SERVICE, "")).toBe(DRAFT)
  })

  it("takes a type out of the relations, and those that had only it", () => {
    const without = remove(DRAFT, SERVICE)
    expect(without.document.types.map((one) => one.name)).toEqual(["Pitfall", "Issue"])
    expect(without.document.relations).toMatchObject([{ name: "FOUND_IN", to: ["Issue"] }])
  })

  it("has a type of mine once it comes from no tool", () => {
    const issue = setType(DRAFT, "Issue", (one) => comesFrom(one, []))
    expect(issue.document.types[2]).toEqual({ name: "Issue", description: "Work to do." })
  })

  it("adds what is suggested", () => {
    const taken = take(DRAFT, {
      id: "s1",
      at: 1,
      type: { name: "Decision", description: "What we chose." },
      relation: null,
      why: "Three of them.",
      session: null,
      trust: "own",
    })
    expect(taken.document.types.at(-1)?.name).toBe("Decision")
  })
})

describe("what a save changes", () => {
  it("tells a rename from a removal, whoever wrote it", () => {
    // Claude wrote the file: nothing says that one became the other.
    const claude = addType(remove(DRAFT, SERVICE), {
      name: "App",
      description: "Something we run.",
    })
    expect(nameChangeOf(ONTOLOGY, claude.document, "type")).toEqual({
      added: ["App"],
      removed: ["Service"],
    })
    expect(heldRenames(ONTOLOGY, claude.document, [])).toEqual([])
    const said = became([], "type", "Service", "App")
    expect(heldRenames(ONTOLOGY, claude.document, said)).toEqual(said)
    expect(became(said, "type", "Service", null)).toEqual([])
  })

  it("forgets a rename that no longer holds", () => {
    const renamed = rename(DRAFT, SERVICE, "App")
    const gone = remove(renamed, { what: "type", name: "App" })
    expect(gone.renames).toEqual([])
    expect(heldRenames(ONTOLOGY, gone.document, renamed.renames)).toEqual([])
    expect(heldRenames(null, renamed.document, renamed.renames)).toEqual([])
  })

  it("keeps a rename whose old name is something new, and says so", () => {
    const { document, renames } = addType(rename(DRAFT, SERVICE, "App"), {
      name: "Service",
      description: "What a customer buys.",
    })
    expect(heldRenames(ONTOLOGY, document, renames)).toEqual(renames)
    expect(fatesOf(ONTOLOGY, document, "type", renames)).toEqual([
      { name: "Service", stays: true, choices: ["App"] },
    ])
    expect(newNamesOf(ONTOLOGY, document, "type", renames)).toEqual(["Service"])
    // The things stay with the old name when I say so: what is new is the other.
    expect(newNamesOf(ONTOLOGY, document, "type", [])).toEqual(["App"])
  })

  it("keeps both renames when two names swap", () => {
    const aside = rename(DRAFT, SERVICE, "Aside")
    const { document, renames } = rename(
      rename(aside, { what: "type", name: "Pitfall" }, "Service"),
      { what: "type", name: "Aside" },
      "Pitfall",
    )
    expect(heldRenames(ONTOLOGY, document, renames)).toHaveLength(2)
    expect(fatesOf(ONTOLOGY, document, "type", renames)).toEqual([
      { name: "Service", stays: true, choices: ["Pitfall"] },
      { name: "Pitfall", stays: true, choices: ["Service"] },
    ])
    expect(newNamesOf(ONTOLOGY, document, "type", renames)).toEqual([])
  })

  it("asks what became of a name that went, then was taken by another", () => {
    const { document, renames } = rename(
      remove(DRAFT, SERVICE),
      { what: "type", name: "Pitfall" },
      "Service",
    )
    expect(heldRenames(ONTOLOGY, document, renames)).toEqual([
      { what: "type", from: "Pitfall", to: "Service" },
    ])
    expect(fatesOf(ONTOLOGY, document, "type", renames)).toEqual([
      { name: "Service", stays: true, choices: [] },
      { name: "Pitfall", stays: false, choices: ["Service"] },
    ])
  })

  it("asks nothing of the names that did not move", () => {
    expect(fatesOf(ONTOLOGY, ONTOLOGY, "type", [])).toEqual([])
    expect(fatesOf(null, ONTOLOGY, "type", [])).toEqual([])
    expect(newNamesOf(null, ONTOLOGY, "relation", [])).toEqual(["AFFECTS", "FOUND_IN"])
  })

  it("gives one name to one thing", () => {
    const said = became(became([], "type", "Service", "App"), "type", "Pitfall", "App")
    expect(said).toEqual([{ what: "type", from: "Pitfall", to: "App" }])
  })
})

describe("the drawing", () => {
  it("has a node for each relation, tied once to each type", () => {
    const { types, edges } = drawingOf({
      ...ONTOLOGY,
      relations: [
        { name: "NEEDS", description: "One needs another.", from: ["Service"], to: ["Service"] },
      ],
    })
    expect(types.map((one) => one.ofTools)).toEqual([false, false, true])
    expect(edges).toEqual([{ source: "relation:NEEDS", target: "type:Service" }])
  })

  it("leads a problem to what it is about", () => {
    const issues = [
      { code: "ontology.typeName", at: "types.1.fields.0.name" },
      { code: "ontology.typeName", at: "relations.0.to" },
      { code: "ontology.typeName", at: "base" },
    ]
    expect(issues.map((one) => aboutOf(ONTOLOGY, one)?.name ?? null)).toEqual([
      "Pitfall",
      "AFFECTS",
      null,
    ])
    expect(
      issuesOf(ONTOLOGY, issues, { what: "type", name: "Pitfall" }).map((one) => one.at),
    ).toEqual(["fields.0.name"])
  })

  it("adds a field under a name that is free", () => {
    const service = { name: "Service", description: "x" }
    expect(addField(addField(service)).fields?.map((one) => one.name)).toEqual(["field", "field2"])
  })
})
