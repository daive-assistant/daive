import { describe, expect, it } from "@effect/vitest"
import { attentionOf, countedTypes, totalOf } from "./home.ts"

describe("the home page", () => {
  it("counts the types of the ontology, and what it no longer has", () => {
    const ontology = {
      version: 1 as const,
      base: "team-7f3a",
      types: [
        { name: "Service", description: "x" },
        { name: "Pitfall", description: "x" },
      ],
      relations: [],
    }
    const counts = { Pitfall: 24, Decision: 3, Old: 0 }
    expect(countedTypes(ontology, counts)).toEqual([
      { name: "Service", count: 0, known: true },
      { name: "Pitfall", count: 24, known: true },
      { name: "Decision", count: 3, known: false },
    ])
    expect(totalOf(counts)).toBe(27)
  })

  it("says only what waits for me", () => {
    expect(attentionOf({ contradictions: 0, misfits: 3, suggestions: [] })).toEqual([
      { what: "misfits", count: 3 },
    ])
  })
})
