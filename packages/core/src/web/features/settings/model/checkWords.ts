import type { CheckKind, Preferences } from "@daive/sdk/contracts"

/** The words I gave my project's checks (`Preferences.sessions.checks`), as typed in a row. */
export type CheckWord = Preferences["sessions"]["checks"][number]

/** The kinds, in the order a row lists them. */
export const CHECK_KINDS: ReadonlyArray<CheckKind> = ["test", "typecheck", "lint", "build"]

/** The longest command a row takes. */
export const CHECK_PREFIX_AT_MOST = 200

/** Control characters, and those that turn the direction of writing. */
const HIDDEN = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu

/** A command typed on one line, without what the receipt could not show as it is. */
const cleanPrefix = (typed: string): string => typed.replace(HIDDEN, "").trim()

/**
 * What the rows come to: each command trimmed, once each (the first of a command typed twice, its
 * kinds joined), the kinds in order. `null` while a row is half done: a command that checks
 * nothing, kinds with no command, or one too long. A row left blank is no row.
 */
export const checkWordsOf = (rows: ReadonlyArray<CheckWord>): ReadonlyArray<CheckWord> | null => {
  const found = new Map<string, Set<CheckKind>>()
  for (const row of rows) {
    const prefix = cleanPrefix(row.prefix)
    if (prefix === "" && row.checks.length === 0) continue
    if (prefix === "" || row.checks.length === 0 || prefix.length > CHECK_PREFIX_AT_MOST) {
      return null
    }
    const kinds = found.get(prefix) ?? new Set<CheckKind>()
    for (const kind of row.checks) kinds.add(kind)
    found.set(prefix, kinds)
  }
  return [...found].map(([prefix, kinds]) => ({
    prefix,
    checks: CHECK_KINDS.filter((kind) => kinds.has(kind)),
  }))
}

/** Whether two lists say the same, row by row. */
export const sameCheckWords = (a: ReadonlyArray<CheckWord>, b: ReadonlyArray<CheckWord>): boolean =>
  a.length === b.length &&
  a.every((row, index) => {
    const other = b[index]
    return (
      other !== undefined &&
      row.prefix === other.prefix &&
      row.checks.length === other.checks.length &&
      row.checks.every((kind, at) => kind === other.checks[at])
    )
  })

/** `kinds` with `kind` ticked or not, in the order of a row. */
export const toggledKind = (
  kinds: ReadonlyArray<CheckKind>,
  kind: CheckKind,
  on: boolean,
): ReadonlyArray<CheckKind> =>
  CHECK_KINDS.filter((one) => (one === kind ? on : kinds.includes(one)))
