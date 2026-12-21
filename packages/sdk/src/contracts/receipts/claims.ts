import type { Receipt, ReceiptSignal } from "./Receipt.ts"

/**
 * What Claude's last text says of the checks, beside what Daive saw: « The 9 billing tests pass. »
 * under a turn whose conversation has no passing check after its last edit. Pure: a text is read,
 * never judged. It errs on silence: a sentence that hedges, asks, negates or speaks of a failure
 * near the claim is no claim, so that the line never cries wolf.
 */

/** What Claude claimed, as the receipt puts it beside the fact. */
export type Claim = "testsPass"

/** The signals under which no check at all passed after the last edit. */
const UNBACKED: ReadonlySet<ReceiptSignal> = new Set<ReceiptSignal>(["stale", "unchecked"])
/**
 * The signals under which a test may have passed after the last edit: a lint that failed after it,
 * or a subagent that finished after it. They speak of a test only when their check is one.
 */
const DOUBTED: ReadonlySet<ReceiptSignal> = new Set<ReceiptSignal>(["failed", "unclear"])

/** The end of a word, letters past ASCII included (`\b` stops at « é »). */
const END = String.raw`(?![\p{L}\p{N}_])`
/** The start of a word, letters past ASCII included. */
const START = String.raw`(?<![\p{L}\p{N}_])`

/** What a claim names: a test, the tests, a test suite, a command of tests, in English or French. */
const SUBJECT = String.raw`\b(?:tests?|specs|suites?)\b:?`
/** The words between the subject and its verb: « the 9 billing tests are now all ». */
const BETWEEN = String.raw`(?:\s+[\p{L}\p{N}'’-]+){0,4}?`
/** What follows a verb used as « passes a value »: no claim. */
const NOT_AN_OBJECT = String.raw`(?!\s+(?:a|an|the|its|their|it|them|this|that|these|those|null|undefined|empty|lint|eslint|biome|typecheck|type-check|un|une|le|la|les|des|du|par|à)${END})`
const VERB = String.raw`(?:pass(?:es|ed|ing)?|green|succeed(?:s|ed)?|passent|(?<!de\s)passe|passés?|réussi(?:ssent|t)?|verts?)${END}`

/** « The 9 billing tests pass », « tests: passing », « les tests de facturation passent ». */
const SUBJECT_THEN_VERB = new RegExp(`${SUBJECT}${BETWEEN}\\s+${VERB}${NOT_AN_OBJECT}`, "u")
/** « It passes all the tests », « passing all 42 unit tests ». */
const VERB_THEN_TESTS =
  /\b(?:pass(?:es|ed)?\s+(?:all\s+(?:of\s+)?(?:the\s+|its\s+)?|the\s+|its\s+)|passing\s+all\s+(?:of\s+)?(?:the\s+|its\s+)?)(?:\d+\s+)?(?:[\p{L}-]+\s+)?tests\b/u

/**
 * A sentence that holds one of these is no claim: it negates, hedges, plans, asks, or speaks of
 * an earlier time. In English and in French.
 */
const HEDGES = new RegExp(
  [
    String.raw`\b(?:not|never|cannot|without|should|would|could|might|may|will|must|need|needs|if|unless|until|once|whether|ensure|verify|confirm|expect|expects|expected to|hopefully|probably|likely|presumably|try|let's|let me|make sure|check that|previously|earlier|originally|used to|before)\b`,
    String.raw`n['’]t\b`,
    String.raw`['’]ll\b`,
    String.raw`${START}(?:ne|jamais|si|s['’]ils?|quand|lorsque|avant|une fois|normalement|espère|espérons|pense|sembl\p{L}*|devr\p{L}*|doi(?:t|vent)|pourr\p{L}*|faudr\p{L}*|vérifi\p{L}*|assur\p{L}*|auparavant)${END}`,
    String.raw`${START}n['’](?=\p{L})`,
  ].join("|"),
  "iu",
)

/** A clause that holds one of these speaks of a failure, or of none: no claim in it. */
const DOUBTS = new RegExp(
  `${START}(?:no|none|fail\\p{L}*|broken|break\\p{L}*|except|skipp\\p{L}*|flaky|pas|plus|aucun\\p{L}*|échou\\p{L}*|cass\\p{L}*|sauf|ignor\\p{L}*)${END}`,
  "iu",
)

/** `text` as sentences, its code blocks and quotes left out, its marks of Markdown removed. */
const sentencesOf = (text: string): ReadonlyArray<string> =>
  text
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(">"))
    .join("\n")
    .replace(/[`*_~]/g, "")
    .replace(/✅|✔️?|☑️?|🟢/gu, " ")
    .split(/(?<=[.!?…;])\s+|\n+/)
    .map((sentence) => sentence.trim().toLowerCase())
    .filter((sentence) => sentence !== "")

/** The clauses of a sentence: cut at its commas, colons and dashes. */
const clausesOf = (sentence: string): ReadonlyArray<string> =>
  sentence.split(/,|\s[—–-]\s|:\s/).map((clause) => clause.trim())

const claimsIn = (clause: string) =>
  !DOUBTS.test(clause) && (SUBJECT_THEN_VERB.test(clause) || VERB_THEN_TESTS.test(clause))

/** Whether `text` says, plainly and without a doubt, that tests pass. */
export const claimsTestsPass = (text: string): boolean =>
  sentencesOf(text).some(
    (sentence) =>
      !sentence.endsWith("?") &&
      !HEDGES.test(sentence) &&
      // « tests: passing » holds its claim across its colon.
      (claimsIn(sentence.replace(/:\s/g, " ")) || clausesOf(sentence).some(claimsIn)),
  )

/**
 * Whether the conversation, as it stood at the end of the turn, has no passing test after the last
 * edit: no check after it (`stale`, `unchecked`), or a test after it that did not pass. A `failed`
 * or `unclear` whose check is not a test (a lint, a subagent after a test that passed) says nothing
 * of the tests: silence.
 */
const unbacked = ({ signal, check }: Pick<Receipt, "signal" | "check">): boolean =>
  UNBACKED.has(signal) ||
  (DOUBTED.has(signal) &&
    check !== null &&
    check.checks.includes("test") &&
    check.outcome !== "passed")

/**
 * What the line under a turn puts beside its flag: Claude's last text says tests pass, and the
 * conversation, as it stood at the end of the turn (`receipt`), has no passing test after the last
 * edit. `null` when it says nothing of it, or when the fact agrees.
 */
export const claimOf = (
  lastText: string | null,
  receipt: Pick<Receipt, "signal" | "check">,
): Claim | null =>
  lastText !== null && unbacked(receipt) && claimsTestsPass(lastText) ? "testsPass" : null
