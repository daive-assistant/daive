import { coreCatalogs, type Issue, issueText, type Text } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { KnowledgeMessages } from "../../../messages.ts"

/** What Claude reads of a sentence made for me: the tools answer in English. */
export interface English {
  readonly say: (text: Text) => string
  /** The issues, one a line, each at its place. */
  readonly issues: (issues: ReadonlyArray<Issue>) => ReadonlyArray<string>
}

export const makeEnglish = (): English => {
  const registry = new CatalogRegistry({ warn: () => undefined })
  for (const catalog of [...coreCatalogs, KnowledgeMessages]) registry.register(catalog)
  const say = (text: Text): string => registry.render(text, "en")
  return {
    say,
    issues: (issues) =>
      issues.map((issue) => {
        const words = say(issueText(issue))
        return issue.at === undefined ? words : `${issue.at}: ${words}`
      }),
  }
}
