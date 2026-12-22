import {
  issueOf,
  type ProjectVariable,
  type Value,
  type VariableDocument,
  type VariableEntry,
  VariablesMessages,
  variableIssues,
} from "@daive/sdk/contracts"

/** What I approved of one variable on this machine. */
export interface VariableApproval {
  /** The `ContentDigest` of its type and value then. */
  readonly digest: string
  /** Its value then, to show what changed since. */
  readonly value: Value
}

/** The fingerprint of the type and the value of a document: what an approval is of. */
export type ContentDigest = (document: Pick<VariableDocument, "type" | "value">) => string

/** Where a file is, and the fingerprint of its text. */
interface FileFacts {
  readonly file: string
  readonly digest: string
}

/** A file that does not read, listed with why. */
export const unreadableEntry = (
  name: string,
  reason: string,
  facts: FileFacts,
  approval: VariableApproval | undefined,
): VariableEntry => ({
  name,
  document: null,
  issues: [issueOf(VariablesMessages.text("issue.unreadable", { reason }))],
  ...facts,
  approved: false,
  approvedValue: approval?.value ?? null,
})

/** The file `name` that holds `document`: a name that is not its file's is a problem of its own. */
export const entryOf = (
  name: string,
  document: VariableDocument,
  facts: FileFacts,
  approval: VariableApproval | undefined,
  digestOf: ContentDigest,
): VariableEntry => {
  const issues = variableIssues(document)
  return {
    name,
    document,
    issues:
      document.name === name
        ? issues
        : [
            ...issues,
            issueOf(
              VariablesMessages.text("issue.nameFile", {
                file: `${name}.json`,
                name: document.name,
              }),
              "name",
            ),
          ],
    ...facts,
    approved: approval?.digest === digestOf(document),
    approvedValue: approval?.value ?? null,
  }
}

/** The variables what I write may use: those without a problem. */
export const usableOf = (
  entries: ReadonlyArray<VariableEntry>,
  digestOf: ContentDigest,
): ReadonlyArray<ProjectVariable> =>
  entries.flatMap(({ document, issues, approved }) =>
    document === null || issues.length > 0
      ? []
      : [
          {
            name: document.name,
            description: document.description,
            type: document.type,
            value: document.value,
            approved,
            digest: digestOf(document),
          },
        ],
  )
