/**
 * A plugin keeps nothing at the level of its modules: all its state lives in its layer. Daive
 * reloads the server side of a plugin in place (spec 24): it imports its sources again under a new
 * generation, builds the new layer and closes the old one, in the same process. A variable of a
 * module survives in the old generation and starts empty in the new one: two truths, one of them
 * stale. So the server and the shared sides of a plugin (`src/server`, `src/shared`) hold none:
 *
 * - no `let` nor `var` at the top level of a module;
 * - no `new Map`, `new Set` (nor their weak forms) at the top level of a module, except a table
 *   that is annotated `ReadonlyMap` or `ReadonlySet`, which says that it is read and never filled;
 * - nothing that runs outside the layer's scope, which would outlive it: `forkDetach`,
 *   `runFork`, `runPromise`, `runSync`, `setInterval`, `setTimeout`, `process.on`.
 *
 * `src/runtime/` is out: it runs in a process of its own, which nothing reloads. So are the tests
 * next to the code (never loaded by the app), `src/web/` (a browser reloads on its own) and
 * `src/sandbox/`.
 *
 * Like the other rules, these read the text of the sources, through `codeOf`: a word in a comment,
 * in a string or in a template (the text of a file written for an editor, say) is not code. They
 * keep an honest mistake out, not a plugin written to get around them: a plugin written outside
 * the repository is not read, and its guide page says so.
 */

import type { Judged } from "./idle.ts"
import { PLUGIN_PLACES, pluginsWithManifest } from "./layout.ts"
import { codeOf, matchesGlob, type Source } from "./scan.ts"

/** The sources of a plugin that run in the server and are reloaded with it. */
export const MODULE_STATE_PLACES = `${PLUGIN_PLACES}/src/{server,shared}/**`

/** A test next to the code: the app never loads it. */
const TEST_FILE = /\.test\.tsx?$/

/** Whether a file is one the rules judge. */
export const isJudgedForModuleState = (path: string): boolean =>
  matchesGlob(path, MODULE_STATE_PLACES) && !TEST_FILE.test(path)

export interface ModuleStateViolation {
  readonly path: string
  readonly line: number
  readonly message: string
}

/** Work that outlives the layer's scope: a call to one of these is refused wherever it stands. */
const OUTLIVES_THE_LAYER = [
  /(?<![\w$])(forkDetach|forkDaemon|runFork|runPromise|runPromiseExit|runSync|runSyncExit|setInterval|setTimeout)\s*(?:<[^()]*>)?\s*\(/g,
  /(?<![.\w$])(process\s*\.\s*(?:on|once|addListener))\s*\(/g,
] as const

const MUTABLE_TABLE = /\bnew\s+(Map|Set|WeakMap|WeakSet)\b/g
const MUTABLE_BINDING = /(?<![.\w$])(let|var)\s+(?=[\w$[{])/g
const READ_ONLY_TABLE = /\bReadonly(?:Map|Set)\b/

const lineIn = (code: string, index: number): number => code.slice(0, index).split("\n").length

/** For each character of the code, how many braces and how many parentheses are open before it. */
const depthsOf = (code: string) => {
  const braces = new Uint16Array(code.length + 1)
  const parens = new Uint16Array(code.length + 1)
  let brace = 0
  let paren = 0
  for (let i = 0; i < code.length; i++) {
    braces[i] = brace
    parens[i] = paren
    const c = code[i]
    if (c === "{") brace++
    else if (c === "}") brace = Math.max(0, brace - 1)
    else if (c === "(") paren++
    else if (c === ")") paren = Math.max(0, paren - 1)
  }
  return { braces, parens }
}

/**
 * The start of the top-level statement a character belongs to: the last line, at or above it, that
 * starts at the first column with something other than a closing or a continuation.
 */
const statementStart = (code: string, index: number, braces: Uint16Array): number => {
  let start = code.lastIndexOf("\n", index) + 1
  while (start > 0) {
    const first = code[start] ?? ""
    if (/[A-Za-z@]/.test(first) && braces[start] === 0) return start
    start = code.lastIndexOf("\n", start - 2) + 1
  }
  return 0
}

/** Every way the sources of a plugin keep state at the level of a module, against the rules. */
export const moduleStateViolations = (
  sources: ReadonlyArray<Source>,
): ReadonlyArray<ModuleStateViolation> =>
  sources
    .filter((source) => isJudgedForModuleState(source.path))
    .flatMap(({ path, text }) => {
      const found: ModuleStateViolation[] = []
      const code = codeOf(text)
      const { braces, parens } = depthsOf(code)
      const fail = (index: number, message: string) =>
        found.push({ path, line: lineIn(code, index), message })

      for (const match of code.matchAll(MUTABLE_BINDING)) {
        const before = code.slice(Math.max(0, match.index - 8), match.index)
        // `declare let x: T` is a type; `for (let i …)` is a variable of a loop.
        if (
          braces[match.index] !== 0 ||
          parens[match.index] !== 0 ||
          /\bdeclare\s*$/.test(before)
        ) {
          continue
        }
        fail(
          match.index,
          `\`${match[1]}\` at the top level of a module: keep state in the plugin's layer`,
        )
      }

      for (const match of code.matchAll(MUTABLE_TABLE)) {
        if (braces[match.index] !== 0) continue
        const head = code.slice(statementStart(code, match.index, braces), match.index)
        // A function or an arrow that builds its table builds a fresh one at each call.
        if (
          /=>|\bfunction\b/.test(head) ||
          (match[1]?.startsWith("Weak") !== true && READ_ONLY_TABLE.test(head))
        ) {
          continue
        }
        fail(
          match.index,
          match[1]?.startsWith("Weak") === true
            ? `new ${match[1]} at the top level of a module: keep state in the plugin's layer`
            : `new ${match[1]} at the top level of a module: annotate it Readonly${match[1]} if it is read only, else keep it in the plugin's layer`,
        )
      }

      for (const pattern of OUTLIVES_THE_LAYER) {
        for (const match of code.matchAll(pattern)) {
          fail(
            match.index,
            `${match[1]?.replace(/\s+/g, "")}: work started outside the layer outlives its scope; fork it in the layer`,
          )
        }
      }
      return found.toSorted((a, b) => a.line - b.line)
    })

/**
 * What the rules judged (`idle.ts`): the sources of the server and shared sides of each plugin of
 * the repository, a row for each. A plugin whose sides hold none judges nothing, and fails.
 */
export const moduleStateJudged = (
  sources: ReadonlyArray<Source>,
  plugins: ReadonlyArray<string> = pluginsWithManifest(),
): ReadonlyArray<Judged> =>
  plugins.map((folder) => ({
    rule: `module state: ${folder}/src/{server,shared}`,
    count: sources.filter(
      (source) => source.path.startsWith(`${folder}/src/`) && isJudgedForModuleState(source.path),
    ).length,
  }))
