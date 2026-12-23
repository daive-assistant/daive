import {
  type CustomEventDocument,
  type CustomEventEntry,
  CustomEventsMessages,
  customEventIssues,
  customEventKindOf,
  type EventKind,
  issueOf,
  readCustomEventFile,
} from "@daive/sdk/contracts"
import { Result } from "effect"

/** The page of the draft `id`. */
export const customEventDraftRoute = (id: string) => `/events/drafts/${id}`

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
): CustomEventEntry => ({
  name,
  document: null,
  issues: [issueOf(CustomEventsMessages.text("issue.unreadable", { reason }))],
  ...facts,
})

/** The file `name` that holds `document`: a name that is not its file's is a problem of its own. */
export const entryOf = (
  name: string,
  document: CustomEventDocument,
  facts: FileFacts,
): CustomEventEntry => {
  const issues = customEventIssues(document)
  const misnamed = document.name !== name
  return {
    name,
    document,
    issues: misnamed
      ? [
          ...issues,
          issueOf(
            CustomEventsMessages.text("issue.nameFile", {
              file: `${name}.json`,
              name: document.name,
            }),
            "name",
          ),
        ]
      : issues,
    ...facts,
  }
}

/** A draft's file as an entry: its name is the one it says, so none is "the wrong file". */
export const draftEntryOf = (text: string, facts: FileFacts): CustomEventEntry => {
  const read = readCustomEventFile(text)
  return Result.isFailure(read)
    ? unreadableEntry("", read.failure.message, facts)
    : entryOf(read.success.name, read.success, facts)
}

/** The title and the line of a draft for the list, from its file as it stands. */
export const draftWordsOf = (
  text: string | undefined,
): { readonly title: string | null; readonly detail: string | null } => {
  const read = text === undefined ? null : readCustomEventFile(text)
  if (read === null || Result.isFailure(read)) return { title: null, detail: null }
  const { label, description } = read.success
  return { title: label.trim() || null, detail: description.trim() || null }
}

/** The kinds of event my files declare: those without a problem. */
export const kindsOf = (entries: ReadonlyArray<CustomEventEntry>): ReadonlyArray<EventKind> =>
  entries.flatMap(({ document, issues }) => {
    const kind = document === null || issues.length > 0 ? null : customEventKindOf(document)
    return kind === null ? [] : [kind]
  })
