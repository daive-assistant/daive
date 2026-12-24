import {
  issueOf,
  literal,
  mySchemaName,
  type NamedSchema,
  readSchemaFile,
  type SchemaDocument,
  type SchemaEntry,
  SchemasMessages,
  schemaIssues,
} from "@daive/sdk/contracts"
import { Result } from "effect"

/** The page of my schema `name`, and of the draft `id`, in Settings. */
export const schemaRoute = (name: string) => `/schemas/mine/${encodeURIComponent(name)}`
export const schemaDraftRoute = (id: string) => `/schemas/drafts/${id}`

/** Where a file is, and the fingerprint of its text. */
interface FileFacts {
  readonly file: string
  readonly digest: string
}

/** A file that does not read, listed with why. */
export const unreadableEntry = (name: string, reason: string, facts: FileFacts): SchemaEntry => ({
  name,
  document: null,
  issues: [issueOf(SchemasMessages.text("issue.unreadable", { reason }))],
  ...facts,
})

/** The file `name` that holds `document`: a name that is not its file's is a problem of its own. */
export const entryOf = (name: string, document: SchemaDocument, facts: FileFacts): SchemaEntry => {
  const issues = schemaIssues(document)
  const misnamed = document.name !== name
  return {
    name,
    document,
    issues: misnamed
      ? [
          ...issues,
          issueOf(
            SchemasMessages.text("issue.nameFile", { file: `${name}.json`, name: document.name }),
            "name",
          ),
        ]
      : issues,
    ...facts,
  }
}

/** A draft's file as an entry: its name is the one it says, so none is "the wrong file". */
export const draftEntryOf = (text: string, facts: FileFacts): SchemaEntry => {
  const read = readSchemaFile(text)
  return Result.isFailure(read)
    ? unreadableEntry("", read.failure.message, facts)
    : entryOf(read.success.name, read.success, facts)
}

/** The title and the line of a draft for the list, from its file as it stands. */
export const draftWordsOf = (
  text: string | undefined,
): { readonly title: string | null; readonly detail: string | null } => {
  const read = text === undefined ? null : readSchemaFile(text)
  if (read === null || Result.isFailure(read)) return { title: null, detail: null }
  const { label, description } = read.success
  return { title: label.trim() || null, detail: description.trim() || null }
}

/** My schemas as the catalog lists them: those without a problem. */
export const namedOf = (entries: ReadonlyArray<SchemaEntry>): ReadonlyArray<NamedSchema> =>
  entries.flatMap(({ document, issues }) =>
    document === null || issues.length > 0
      ? []
      : [
          {
            name: mySchemaName(document.name),
            plugin: "core",
            label: literal(document.label),
            description: document.description,
            type: document.schema,
            ...(document.keyField === undefined ? {} : { keyField: document.keyField }),
            ...(document.labelField === undefined ? {} : { labelField: document.labelField }),
            mine: true as const,
            href: schemaRoute(document.name),
          },
        ],
  )
