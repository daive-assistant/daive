import type { VariableEntry } from "@daive/sdk/contracts"

/** The entries whose name, description or value holds every word of `query`. */
export const filterEntries = (
  entries: ReadonlyArray<VariableEntry>,
  query: string,
): ReadonlyArray<VariableEntry> => {
  const asked = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((entry) => {
    const { document } = entry
    const said = [
      entry.name,
      ...(document === null ? [] : [document.description, JSON.stringify(document.value)]),
    ]
      .join(" ")
      .toLowerCase()
    return asked.every((word) => said.includes(word))
  })
}

/** Whether it waits for my yes: someone else wrote it, and it can be used. */
export const toApprove = (entry: VariableEntry): boolean =>
  !entry.approved && entry.document !== null && entry.issues.length === 0

/** The addresses of the pages; one variable's is `variableRoute`. */
export const LIST = "/settings/variables"
export const NEW = `${LIST}/new`
