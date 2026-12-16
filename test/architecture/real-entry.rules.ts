/**
 * The real entry is started, never imported. `packages/core/src/server/main.ts` is the real Daive:
 * the project the person runs, its own home, the children's environment taken from the person's
 * own. It is started as a process by `daive dev` and `daive start`, which find it by a path the
 * command's table names (`ENTRIES.main`, `cli/commands.ts`); no file imports it, and no other file
 * names it. A sandbox, a test or a plugin that imports the composition (`app/`,
 * `@daive/core/composition`) or the harness therefore never reaches it.
 *
 * What only the real entry may compose is composed there and nowhere else:
 * - the children's environment taken from this process's (`ChildEnvFromProcess`), named by its
 *   declaration, the platform's index, the guard of the state root (which runs `git` for the real
 *   app alone) and `main.ts`; a sandbox and a test give their children an isolated one;
 * - the mode `production`, which only `main.ts` says;
 * - and the real entry checks its state root (`checkStateRoot`) before it composes the app
 *   (`makeApp`), so that a sandbox's home, or a state git would commit, is refused first.
 *
 * Tests are not judged: one may name the entry or the mode as data.
 */

import { filesJudged, type Judged } from "./idle.ts"
import { codeOf, importsOf, lex, resolveRelative, type Source } from "./scan.ts"

export const SERVER_SRC = "packages/core/src/server"
export const REAL_ENTRY = `${SERVER_SRC}/main.ts`
export const COMMANDS = "packages/core/src/cli/commands.ts"

/** The children's environment of the real app, and the files that may name it. */
export const REAL_CHILD_ENV = "ChildEnvFromProcess"
export const CHILD_ENV_NAMERS: ReadonlyArray<string> = [
  `${SERVER_SRC}/platform/ChildEnv.ts`,
  `${SERVER_SRC}/platform/index.ts`,
  `${SERVER_SRC}/platform/StateRoot.ts`,
  REAL_ENTRY,
]

/** The mode of the real app, which only the real entry says. */
export const REAL_MODE = "production"

const TEST_FILE = /(?:\.test\.tsx?$|(?:^|\/)test\/)/

export interface EntryViolation {
  readonly path: string
  readonly line: number
  readonly message: string
}

/** Whether a string literal of `path` names the real entry. */
const namesEntry = (path: string, value: string): boolean =>
  (value.startsWith(".") && resolveRelative(path, value) === REAL_ENTRY) ||
  /(?:^|\/)core\/src\/server\/main(?:\.ts)?$/.test(value)

const lineAt = (code: string, index: number): number => code.slice(0, index).split("\n").length

/** The value `ENTRIES.main` is given in the command's table, `undefined` if it has none. */
export const entriesMainOf = (text: string): string | undefined => {
  const { code, literals } = lex(text)
  const table = /\bENTRIES\b[^=]*=\s*\{([^}]*)\}/.exec(code)?.[1]
  const index = table === undefined ? undefined : /\bmain\s*:\s*"#(\d+)"/.exec(table)?.[1]
  return index === undefined ? undefined : literals[Number(index)]?.value
}

/** Every import of the real entry, every other file that names it, and what only it composes. */
export const entryViolations = (sources: ReadonlyArray<Source>): ReadonlyArray<EntryViolation> =>
  sources.flatMap(({ path, text }) => {
    if (TEST_FILE.test(path)) return []
    const found: EntryViolation[] = []
    const fail = (line: number, message: string) => found.push({ path, line, message })

    const imported = new Set<number>()
    for (const ref of importsOf(text)) {
      if (
        namesEntry(path, ref.specifier) ||
        /^@daive\/core\/(?:src\/)?server\/main/.test(ref.specifier)
      ) {
        imported.add(ref.line)
        fail(ref.line, `${REAL_ENTRY} is started as a process, never imported (${ref.specifier})`)
      }
    }
    for (const literal of lex(text).literals) {
      if (path === COMMANDS || imported.has(literal.line) || !namesEntry(path, literal.value))
        continue
      fail(
        literal.line,
        `"${literal.value}" names the real entry: only ${COMMANDS} does (ENTRIES.main)`,
      )
    }

    const { code, literals } = lex(text)
    if (!CHILD_ENV_NAMERS.includes(path)) {
      for (const match of code.matchAll(new RegExp(`\\b${REAL_CHILD_ENV}\\b`, "g"))) {
        fail(
          lineAt(code, match.index),
          `${REAL_CHILD_ENV} is the real app's: only the real entry composes it (a sandbox or a test isolates its children)`,
        )
      }
    }
    if (path !== REAL_ENTRY) {
      for (const match of code.matchAll(/\bmode\s*:\s*"#(\d+)"/g)) {
        if (literals[Number(match[1])]?.value === REAL_MODE) {
          fail(lineAt(code, match.index), `mode "${REAL_MODE}" is said by the real entry alone`)
        }
      }
    }
    return found
  })

/** What the real entry runs on its state root, and what composes the app. */
const GUARD = "checkStateRoot("
const COMPOSED = "makeApp("

/**
 * Why the real entry's text is refused, `null` when it is not: it checks its state root
 * (`platform/StateRoot.ts`) before it composes the app with the real adapters.
 */
export const unguardedEntry = (sources: ReadonlyArray<Source>): string | null => {
  const text = sources.find((source) => source.path === REAL_ENTRY)?.text
  if (text === undefined) return `${REAL_ENTRY} is not there`
  const code = codeOf(text)
  const guard = code.indexOf(GUARD)
  const composed = code.indexOf(COMPOSED)
  if (composed === -1) return `${REAL_ENTRY} composes no app: this rule judges nothing`
  if (guard === -1) return `${REAL_ENTRY} does not check its state root (${GUARD}…)`
  return guard < composed ? null : `${REAL_ENTRY} checks its state root after it composes the app`
}

/**
 * What the rule judged (`idle.ts`): the real entry and the command's table are there, the table
 * names the entry as `ENTRIES.main`, and the entry composes what only it may.
 */
export const entryJudged = (sources: ReadonlyArray<Source>): ReadonlyArray<Judged> => {
  const textOf = (path: string) => sources.find((source) => source.path === path)?.text ?? ""
  const main = entriesMainOf(textOf(COMMANDS))
  const entryCode = codeOf(textOf(REAL_ENTRY))
  return [
    ...filesJudged(
      "the real entry is started, never imported",
      [...new Set([REAL_ENTRY, COMMANDS, ...CHILD_ENV_NAMERS])],
      sources,
    ),
    {
      rule: `the real entry is started, never imported: ${COMMANDS} names it as ENTRIES.main`,
      count: main !== undefined && namesEntry(COMMANDS, main) ? 1 : 0,
    },
    {
      rule: `the real entry is started, never imported: ${REAL_ENTRY} composes ${REAL_CHILD_ENV}`,
      count: entryCode.includes(REAL_CHILD_ENV) ? 1 : 0,
    },
    {
      rule: `the real entry is started, never imported: ${REAL_ENTRY} says the mode ${REAL_MODE}`,
      count: lex(textOf(REAL_ENTRY)).literals.some(({ value }) => value === REAL_MODE) ? 1 : 0,
    },
  ]
}
