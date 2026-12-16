import type { AnyCatalog, Message } from "./Catalog.ts"
import { formatters } from "./Formatters.ts"
import { LANGUAGES, type Language } from "./Language.ts"

/** A sentence of a catalog that breaks a rule of the copy. */
export interface CopyIssue {
  /** The full key, `<namespace>.<message>`. */
  readonly key: string
  readonly language: Language
  readonly rule: CopyRule
  readonly sentence: string
}

export type CopyRule = "ellipsis" | "exclamationMark" | "emDash" | "straightQuotes"

const RULES: ReadonlyArray<{
  readonly rule: CopyRule
  readonly languages: ReadonlyArray<Language>
  readonly pattern: RegExp
}> = [
  { rule: "ellipsis", languages: LANGUAGES, pattern: /…|\.\.\./ },
  // An exclamation mark, but not the one of a merge request reference (`team/api!42`).
  { rule: "exclamationMark", languages: LANGUAGES, pattern: /!(?!\d)/ },
  { rule: "emDash", languages: LANGUAGES, pattern: /—/ },
  // Quotes are curly in prose, never the typewriter ".
  { rule: "straightQuotes", languages: LANGUAGES, pattern: /"/ },
]

/** The rules a sentence of `language` breaks, for the catalogs and for the docs' prose. */
export const sentenceIssues = (sentence: string, language: Language): ReadonlyArray<CopyRule> =>
  RULES.flatMap(({ rule, languages, pattern }) =>
    languages.includes(language) && pattern.test(sentence) ? [rule] : [],
  )

/** Parameters any message function can read: every name gives the same count. */
const sampleParams = (n: number): unknown =>
  new Proxy({}, { get: (_, name) => (typeof name === "string" ? n : undefined) })

/**
 * The sentences a message can produce for the check: itself when fixed; a function is called with
 * every parameter at 0, 1 and 2 (to reach its plural branches), and skipped if it throws.
 */
const sentencesOf = (message: Message, language: Language): ReadonlyArray<string> => {
  if (typeof message === "string") return [message]
  const call = message as (params: unknown, f: ReturnType<typeof formatters>) => string
  const sentences: Array<string> = []
  for (const n of [0, 1, 2]) {
    try {
      sentences.push(call(sampleParams(n), formatters(language)))
    } catch {
      // A message that needs real parameters is checked by its own tests.
    }
  }
  return sentences
}

/**
 * Checks the copy rules every catalog follows: no ellipsis, exclamation mark, em dash or
 * typewriter quote. Each package runs it over its own catalogs.
 */
export const copyIssues = (catalog: AnyCatalog): ReadonlyArray<CopyIssue> => {
  const issues: Array<CopyIssue> = []
  for (const language of LANGUAGES) {
    for (const [key, message] of Object.entries(catalog.messages[language])) {
      for (const sentence of new Set(sentencesOf(message, language))) {
        for (const rule of sentenceIssues(sentence, language))
          issues.push({ key: `${catalog.namespace}.${key}`, language, rule, sentence })
      }
    }
  }
  return issues
}
