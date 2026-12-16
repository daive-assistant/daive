/**
 * The core knows no checkout. What its server runs is a project it is told (`DAIVE_PROJECT`), and
 * what it reads of itself lies in its own package: once installed in a project's `node_modules`,
 * the folders above it are somebody else's. So a source of a package that is installed in a
 * project (`@daive/core`, `@daive/sandbox`) finds nothing from where its own file lies but what
 * its package holds: `new URL("<path>", import.meta.url)` stays in the package, and nothing names
 * a `REPOSITORY`.
 *
 * The path is one fixed string, which this rule reads, or a member of a table of fixed strings of
 * the same package (`ENTRIES.main`), which it reads too. The harnesses (`src/testing/`) are the
 * one exception: they find the example project of the checkout a test runs in. A path that leaves
 * the package on purpose is named in `LEAVES`, with why.
 */

import { foldersJudged, type Judged } from "./idle.ts"
import { lex, packageOf, resolveRelative, type Source } from "./scan.ts"

/** The packages installed in a project, and the sources the rule reads. */
export const PACKAGES = ["packages/core", "packages/sandbox"]
export const READ = PACKAGES.map((folder) => `${folder}/src`)

/** The harnesses: the folders that may find the checkout from their own file. */
export const HARNESSES = PACKAGES.map((folder) => `${folder}/src/testing/`)

/** The paths that leave the package on purpose, by file, and why. */
export const LEAVES: Readonly<Record<string, Readonly<Record<string, string>>>> = {}

export interface CheckoutViolation {
  readonly path: string
  readonly line: number
  readonly message: string
}

/** What the rule judged (`idle.ts`): the sources of each package it reads. */
export const checkoutJudged = (
  sources: ReadonlyArray<Source>,
  folders: ReadonlyArray<string> = READ,
): ReadonlyArray<Judged> => foldersJudged("the core knows no checkout", folders, sources)

const OWN_URL = /\bnew\s+URL\s*\(([^()]*),\s*import\s*\.\s*meta\s*\.\s*url\s*\)/g
const OWN_PLACE = /\bimport\s*\.\s*meta\s*\.\s*(?:dirname|filename)\b/g
const REPOSITORY = /\bREPOSITORY\b/g
const MEMBER = /^\s*([A-Z][A-Z0-9_]*)\s*\.\s*([A-Za-z_$][\w$]*)\s*$/

/** How many paths of its own the sources resolve: what shows the rule still reads something. */
export const ownPathsOf = (sources: ReadonlyArray<Source>): number =>
  sources.reduce((count, { text }) => count + [...lex(text).code.matchAll(OWN_URL)].length, 0)

/** The string `table.key` is given where `table` is declared among the sources, if it is one. */
export const memberOf = (
  sources: ReadonlyArray<Source>,
  table: string,
  key: string,
): string | undefined => {
  for (const { text } of sources) {
    const { code, literals } = lex(text)
    const body = new RegExp(`\\bconst\\s+${table}\\b[^=]*=\\s*\\{([^}]*)\\}`).exec(code)?.[1]
    const index =
      body === undefined ? undefined : new RegExp(`\\b${key}\\s*:\\s*"#(\\d+)"`).exec(body)?.[1]
    if (index !== undefined) return literals[Number(index)]?.value
  }
  return undefined
}

/** Where a source, the harnesses aside, reaches out of its package or names a checkout. */
export const checkoutViolations = (
  sources: ReadonlyArray<Source>,
  leaves: Readonly<Record<string, Readonly<Record<string, string>>>> = LEAVES,
): ReadonlyArray<CheckoutViolation> =>
  sources
    .filter(({ path }) => !HARNESSES.some((harness) => path.startsWith(harness)))
    .flatMap(({ path, text }) => {
      const { code, literals } = lex(text)
      const own = packageOf(path) ?? path
      const lineAt = (index: number) => code.slice(0, index).split("\n").length
      const found: CheckoutViolation[] = []
      for (const match of code.matchAll(OWN_URL)) {
        const argument = match[1] ?? ""
        const literal = /^\s*"#(\d+)"\s*$/.exec(argument)
        const member = MEMBER.exec(argument)
        const value =
          literal !== null
            ? literals[Number(literal[1])]?.value
            : member !== null
              ? memberOf(
                  sources.filter((source) => packageOf(source.path) === own),
                  member[1] ?? "",
                  member[2] ?? "",
                )
              : undefined
        if (value === undefined) {
          found.push({
            path,
            line: lineAt(match.index),
            message:
              "a path from the file's own place is one fixed string, or a member of a table of them, which this rule reads",
          })
          continue
        }
        const target = resolveRelative(path, value)
        const inside = target === own || target.startsWith(`${own}/`)
        if (!inside && leaves[path]?.[value] === undefined) {
          found.push({
            path,
            line: lineAt(match.index),
            message: `"${value}" leaves the package ${own} (${target}): once installed, the folders above it are a project's, never a checkout`,
          })
        }
      }
      for (const match of code.matchAll(OWN_PLACE)) {
        found.push({
          path,
          line: lineAt(match.index),
          message:
            'the file\'s own place is read one way, which this rule follows: new URL("<path>", import.meta.url)',
        })
      }
      for (const match of code.matchAll(REPOSITORY)) {
        found.push({
          path,
          line: lineAt(match.index),
          message:
            "the core has no REPOSITORY: it is told a project, and finds nothing else from where it lies",
        })
      }
      return found
    })

/** The marks of `LEAVES` that no source uses any more. */
export const staleLeaves = (
  sources: ReadonlyArray<Source>,
  leaves: Readonly<Record<string, Readonly<Record<string, string>>>> = LEAVES,
): ReadonlyArray<string> =>
  Object.entries(leaves).flatMap(([path, marked]) => {
    const source = sources.find((one) => one.path === path)
    const values = source === undefined ? [] : lex(source.text).literals.map(({ value }) => value)
    return Object.keys(marked)
      .filter((value) => !values.includes(value))
      .map((value) => `${path}: "${value}" is marked as leaving the package, and is not there`)
  })
