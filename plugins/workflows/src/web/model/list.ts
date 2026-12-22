import type { WorkflowEntry } from "../../shared/rpcs.ts"

/** The list of my workflows, narrowed by what I type and by what they start from. Pure. */

/** The kinds of target a workflow starts from; none: it is launched by itself. */
export const kindsOf = (entry: WorkflowEntry): ReadonlyArray<string> => [
  ...new Set((entry.document?.bindings ?? []).map((one) => one.kind)),
]

/** What the list is narrowed to: every workflow, those launched by themselves, those of a kind. */
export type KindFilter = "all" | "itself" | { readonly kind: string }

/** The choices of the list, with how many workflows each keeps; one alone narrows nothing. */
export const kindChoices = (
  entries: ReadonlyArray<WorkflowEntry>,
): ReadonlyArray<{ readonly filter: KindFilter; readonly count: number }> => {
  const read = entries.filter((entry) => entry.document !== null)
  const counts = new Map<string, number>()
  for (const kind of read.flatMap(kindsOf)) counts.set(kind, (counts.get(kind) ?? 0) + 1)
  const itself = read.filter((entry) => kindsOf(entry).length === 0).length
  const choices = [
    ...[...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([kind, count]) => ({
        filter: { kind },
        count,
      })),
    ...(itself === 0 ? [] : [{ filter: "itself" as const, count: itself }]),
  ]
  return choices.length < 2 ? [] : [{ filter: "all", count: entries.length }, ...choices]
}

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/** The workflows whose name, label or description holds every word of `query`, of the kind asked. */
export const filterWorkflows = (
  entries: ReadonlyArray<WorkflowEntry>,
  query: string,
  filter: KindFilter,
): ReadonlyArray<WorkflowEntry> => {
  const words = plain(query).split(/\s+/).filter(Boolean)
  return entries.filter((entry) => {
    const kinds = kindsOf(entry)
    const kept =
      filter === "all" ||
      (filter === "itself"
        ? entry.document !== null && kinds.length === 0
        : kinds.includes(filter.kind))
    const said = plain(
      `${entry.name} ${entry.document?.label ?? ""} ${entry.document?.description ?? ""}`,
    )
    return kept && words.every((word) => said.includes(word))
  })
}
