import { type CatalogSnapshot, fingerprint } from "@daive/sdk/contracts"
import { allSteps, printDocument, type WorkflowDocument } from "./document.ts"

/**
 * The writes of a workflow: which of its functions write, which of them I let leave without asking
 * (`writes` of the document), and whether I approved that on this machine. Pure.
 */

/** What an approval holds for: the document whole, whatever the layout of its file. */
export const documentDigest = (document: WorkflowDocument): string =>
  fingerprint(printDocument(document))

/** One write of a workflow, as its settings list it. */
export interface WorkflowWrite {
  /** `<plugin>.<name>`. */
  readonly id: string
  /** `null` when no plugin offers it now, or when it is not a write. */
  readonly info: CatalogSnapshot["functions"][number] | null
  readonly allowed: boolean
}

/** The writes its **Function** steps make, in their order, then those allowed that no step makes. */
export const writesOf = (
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<WorkflowWrite> => {
  const allowed = new Set(document.writes ?? [])
  const writeOf = (id: string) =>
    catalog.functions.find((one) => one.id === id && one.effect === "write") ?? null
  const made = allSteps(document.steps).flatMap(({ step }) =>
    step.kind === "function" && writeOf(step.function) !== null ? [step.function] : [],
  )
  return [...new Set([...made, ...allowed])].map((id) => ({
    id,
    info: writeOf(id),
    allowed: allowed.has(id),
  }))
}

/** `document` with the write `id` allowed, or asking again. */
export const withWrite = (
  document: WorkflowDocument,
  id: string,
  allowed: boolean,
): WorkflowDocument => {
  const { writes = [], ...rest } = document
  const others = writes.filter((one) => one !== id)
  const next = allowed ? [...others, id].toSorted() : others
  return next.length === 0 ? rest : { ...rest, writes: next }
}

/** Whether what the workflow `name` allows waits for my approval on this machine. */
export const needsApproval = (
  document: WorkflowDocument,
  name: string,
  approvals: Readonly<Record<string, string>>,
): boolean =>
  (document.writes ?? []).length > 0 &&
  !(Object.hasOwn(approvals, name) && approvals[name] === documentDigest(document))

/** The writes that leave without asking: those the document allows, once I approved it as it is. */
export const approvedWrites = (
  document: WorkflowDocument,
  name: string,
  approvals: Readonly<Record<string, string>>,
): ReadonlySet<string> =>
  new Set(needsApproval(document, name, approvals) ? [] : (document.writes ?? []))
