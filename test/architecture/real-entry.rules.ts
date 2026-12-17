/**
 * The real entry is started, never imported. `packages/core/src/server/main.ts` is the real Daive:
 * the project the person runs, its own home, the children's environment taken from the person's
 * own. It is started as a process by `daive dev` and `daive start`, which find it by a path the
 * command's table names (`ENTRIES.main`, `cli/commands.ts`); no file imports it, and no other file
 * names it. A sandbox, a test or a plugin that imports the composition (`app/`,
 * `@daive/core/composition`) or the harness therefore never reaches it.
 *
 * What only the real entry may compose is composed by its adapters (`app/RealAdapters.ts`), which
 * only the real entry imports, and nowhere else:
 * - the real Claude Code (`sessions/adapters/ClaudeCodeSdk.ts`, the one importer of the Agent SDK:
 *   `imports.rules.ts`), which only the real adapters import, and which neither the sessions' index,
 *   the app's, the composition nor the harness hands on: a sandbox and a test play a scripted one;
 * - the children's environment taken from this process's (`ChildEnvFromProcess`), named by its
 *   declaration, the platform's index, the guard of the state root (which runs `git` for the real
 *   app alone) and the real adapters; a sandbox and a test give their children an isolated one;
 * - the mode `production`, which only the real adapters say;
 * - and the real entry checks its state root (`checkStateRoot`) before it makes its adapters or
 *   composes the app (`makeApp`), so that a sandbox's home, or a state git would commit, is refused
 *   before any real Claude Code can start.
 *
 * Tests are judged on what they import: none imports the entry, the real adapters or the real
 * Claude Code, but the one test that proves the real Claude Code dies outside production
 * (`GUARD_TEST`), which nothing else may load. What the real Claude Code translates is read from a
 * file of its own (`sdkTranslation.ts`), which loads no SDK. A test may still name the entry or
 * the mode as data.
 */

import { filesJudged, type Judged } from "./idle.ts"
import { codeOf, importsOf, lex, resolveRelative, type Source } from "./scan.ts"

export const SERVER_SRC = "packages/core/src/server"
export const REAL_ENTRY = `${SERVER_SRC}/main.ts`
export const COMMANDS = "packages/core/src/cli/commands.ts"

/** The adapters of the real app, which the real entry alone imports. */
export const REAL_ADAPTERS = `${SERVER_SRC}/app/RealAdapters.ts`
/** The real Claude Code, which the real adapters alone import. */
export const REAL_CLAUDE = `${SERVER_SRC}/sessions/adapters/ClaudeCodeSdk.ts`
/** The one file that may import each of them. */
export const IMPORTED_ONLY_BY: ReadonlyArray<readonly [string, string]> = [
  [REAL_CLAUDE, REAL_ADAPTERS],
  [REAL_ADAPTERS, REAL_ENTRY],
]

/** The children's environment of the real app, and the files that may name it. */
export const REAL_CHILD_ENV = "ChildEnvFromProcess"
export const CHILD_ENV_NAMERS: ReadonlyArray<string> = [
  `${SERVER_SRC}/platform/ChildEnv.ts`,
  `${SERVER_SRC}/platform/index.ts`,
  `${SERVER_SRC}/platform/StateRoot.ts`,
  REAL_ADAPTERS,
]

/** The mode of the real app, which only the real adapters say. */
export const REAL_MODE = "production"

const TEST_FILE = /(?:\.test\.tsx?$|(?:^|\/)test\/)/

/**
 * The contexts of the server that open sessions or launch what does, and so could reach the real
 * Claude Code: the sessions themselves, the catalog, the runs and the automations. The rule judges
 * their files like every other; a scan that stopped reading one of their folders judges nothing
 * there, and says so (`entryJudged`).
 */
export const JUDGED_CONTEXTS: ReadonlyArray<string> = ["sessions", "catalog", "runs", "triggers"]

/** The one test that loads the real Claude Code: to prove it dies outside production. */
export const GUARD_TEST = "packages/core/test/server/sessions/ClaudeCodeSdk.guard.test.ts"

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

/**
 * The file a specifier of `path` imports, when it names one of the workspace by its path: relative,
 * or through the core's package (`@daive/core/src/…`).
 */
const targetOf = (path: string, specifier: string): string | null => {
  if (specifier.startsWith(".")) return resolveRelative(path, specifier)
  const inCore = /^@daive\/core\/(src\/.+)$/.exec(specifier)?.[1]
  return inCore === undefined ? null : `packages/core/${inCore}`
}

/**
 * Every import of the real entry, every other file that names it, every import of the real adapters
 * or the real Claude Code but by the one file that may, and what only they compose.
 */
export const entryViolations = (sources: ReadonlyArray<Source>): ReadonlyArray<EntryViolation> =>
  sources.flatMap(({ path, text }) => {
    const found: EntryViolation[] = []
    const fail = (line: number, message: string) => found.push({ path, line, message })
    const test = TEST_FILE.test(path)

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
    for (const ref of importsOf(text)) {
      const target = targetOf(path, ref.specifier)
      for (const [imported, by] of IMPORTED_ONLY_BY) {
        if (
          target === imported &&
          path !== by &&
          !(path === GUARD_TEST && imported === REAL_CLAUDE)
        ) {
          fail(ref.line, `${imported} is imported by ${by} alone (${ref.specifier})`)
        }
      }
    }
    // What follows judges the code alone: a test may name the entry or the mode as data.
    if (test) return found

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
          `${REAL_CHILD_ENV} is the real app's: only ${REAL_ADAPTERS} composes it (a sandbox or a test isolates its children)`,
        )
      }
    }
    if (path !== REAL_ADAPTERS) {
      for (const match of code.matchAll(/\bmode\s*:\s*"#(\d+)"/g)) {
        if (literals[Number(match[1])]?.value === REAL_MODE) {
          fail(lineAt(code, match.index), `mode "${REAL_MODE}" is said by ${REAL_ADAPTERS} alone`)
        }
      }
    }
    return found
  })

/** What the real entry runs on its state root, and what it composes the app with. */
const GUARD = "checkStateRoot("
const COMPOSED = ["makeApp(", "RealAdapters("] as const

/**
 * Why the real entry's text is refused, `null` when it is not: it checks its state root
 * (`platform/StateRoot.ts`) before it makes the real adapters and composes the app with them.
 */
export const unguardedEntry = (sources: ReadonlyArray<Source>): string | null => {
  const text = sources.find((source) => source.path === REAL_ENTRY)?.text
  if (text === undefined) return `${REAL_ENTRY} is not there`
  const code = codeOf(text)
  const guard = code.indexOf(GUARD)
  for (const composed of COMPOSED) {
    const at = code.indexOf(composed)
    if (at === -1) return `${REAL_ENTRY} calls no ${composed}…): this rule judges nothing`
    if (guard === -1) return `${REAL_ENTRY} does not check its state root (${GUARD}…)`
    if (at < guard) return `${REAL_ENTRY} checks its state root after ${composed}…)`
  }
  return null
}

/**
 * What the rule judged (`idle.ts`): the real entry, its adapters, the real Claude Code and the
 * command's table are there, the table names the entry as `ENTRIES.main`, each file is imported by
 * the one that may, the real adapters compose what only they may, and the sources of each context
 * of `JUDGED_CONTEXTS` are among those judged.
 */
export const entryJudged = (sources: ReadonlyArray<Source>): ReadonlyArray<Judged> => {
  const textOf = (path: string) => sources.find((source) => source.path === path)?.text ?? ""
  const main = entriesMainOf(textOf(COMMANDS))
  const adaptersText = textOf(REAL_ADAPTERS)
  return [
    ...filesJudged(
      "the real entry is started, never imported",
      [...new Set([REAL_ENTRY, COMMANDS, REAL_CLAUDE, GUARD_TEST, ...CHILD_ENV_NAMERS])],
      sources,
    ),
    ...IMPORTED_ONLY_BY.map(([imported, by]) => ({
      rule: `the real entry is started, never imported: ${by} imports ${imported}`,
      count: importsOf(textOf(by)).filter((ref) => targetOf(by, ref.specifier) === imported).length,
    })),
    {
      rule: `the real entry is started, never imported: ${COMMANDS} names it as ENTRIES.main`,
      count: main !== undefined && namesEntry(COMMANDS, main) ? 1 : 0,
    },
    {
      rule: `the real entry is started, never imported: ${REAL_ADAPTERS} composes ${REAL_CHILD_ENV}`,
      count: codeOf(adaptersText).includes(REAL_CHILD_ENV) ? 1 : 0,
    },
    {
      rule: `the real entry is started, never imported: ${REAL_ADAPTERS} says the mode ${REAL_MODE}`,
      count: lex(adaptersText).literals.some(({ value }) => value === REAL_MODE) ? 1 : 0,
    },
    ...JUDGED_CONTEXTS.map((context) => ({
      rule: `the real entry is started, never imported: the sources of ${SERVER_SRC}/${context}/`,
      count: sources.filter(({ path }) => path.startsWith(`${SERVER_SRC}/${context}/`)).length,
    })),
  ]
}
