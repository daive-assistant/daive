import { CatalogRegistry } from "../../i18n/index.ts"
import { CustomEventsMessages } from "../events/customMessages.ts"
import { type Issue, issueText } from "./Issue.ts"
import { ValueMessages } from "./messages.ts"
import { SchemaMessages } from "./schemaMessages.ts"

/** Where a problem of the value `name` is: `findings`, or `findings.0.line` for one in it. */
export const issuePlace = (name: string, issue: Issue): string =>
  issue.at === undefined ? name : `${name}.${issue.at}`

/**
 * The sentence of a problem of a value (`valueIssues`), of a schema (`typeOfSchema`) or of what an
 * event is recorded with (`eventInputIssues`), in
 * English: for a model, a log or an error, where no reader's language applies.
 */
export const issueWords = (issue: Issue): string => {
  const english = new CatalogRegistry()
  english.register(ValueMessages)
  english.register(SchemaMessages)
  english.register(CustomEventsMessages)
  return english.render(issueText(issue), "en")
}
