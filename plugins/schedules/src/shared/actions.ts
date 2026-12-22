import { type CatalogSnapshot, opensSessionOf, parseSubjectKey } from "@daive/sdk/contracts"

/** What the frequency bound reads of an action: whether it opens Claude; `null` when unknown now. */
export const actionInfoOf = (
  catalog: CatalogSnapshot | null,
  action: string,
): { readonly opensSession: boolean } | null => {
  const subject = parseSubjectKey(action)
  if (catalog === null || subject === null) return null
  const known = catalog.launchables.some(
    (one) => one.subject.kind === subject.kind && one.subject.name === subject.name,
  )
  return known ? { opensSession: opensSessionOf(catalog.actionKinds, subject.kind) } : null
}
