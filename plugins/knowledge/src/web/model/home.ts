import type { Home, Ontology, OntologyState } from "../../shared/index.ts"

/** What the home page gathers. Pure. */

/** The ontology the base goes by: as the server, only one that reads and has no problem. */
export const usableOf = ({ document, issues }: OntologyState): Ontology | null =>
  issues.length === 0 ? document : null

/** The types with how many things each has: those of the ontology, then what it no longer has. */
export const countedTypes = (
  ontology: Ontology,
  counts: Home["counts"],
): ReadonlyArray<{ readonly name: string; readonly count: number; readonly known: boolean }> => {
  const names = ontology.types.map((one) => one.name)
  return [
    ...names.map((name) => ({ name, count: counts[name] ?? 0, known: true })),
    ...Object.entries(counts).flatMap(([name, count]) =>
      names.includes(name) || count === 0 ? [] : [{ name, count, known: false }],
    ),
  ]
}

export const totalOf = (counts: Home["counts"]): number =>
  Object.values(counts).reduce((sum, count) => sum + count, 0)

export type Attention = "contradictions" | "misfits" | "suggestions"

/** What waits for me, what weighs most first. */
export const attentionOf = (
  home: Pick<Home, "contradictions" | "misfits" | "suggestions">,
): ReadonlyArray<{ readonly what: Attention; readonly count: number }> =>
  [
    { what: "contradictions" as const, count: home.contradictions },
    { what: "misfits" as const, count: home.misfits },
    { what: "suggestions" as const, count: home.suggestions.length },
  ].filter((one) => one.count > 0)
