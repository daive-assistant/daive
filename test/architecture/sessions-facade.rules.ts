/**
 * The sessions a plugin sees (`@daive/sdk/server`'s `Sessions`): every session as a row shows it,
 * and whole only those it holds (`OwnSession`). The core keeps the whole service under a tag of its
 * own (`HeldSessions`); the facade is written key by key (`app/pluginSessions.ts`), never spread
 * from the core's service, so that a method added to the core never leaks to the plugins. A
 * plugin's sources name none of the core's RPCs that answer for me, let a rule start alone or turn a
 * plugin on or off.
 *
 * Read from the sources' text: it keeps a mistake out, not a plugin written to get around it.
 */

import { codeOf, escapeRegExp } from "./scan.ts"

/** The SDK's facade and the file of the core that builds it for each plugin. */
export const FACADE_FILE = "packages/sdk/src/server/Sessions.ts"
export const BUILDER_FILE = "packages/core/src/server/app/pluginSessions.ts"

/** The keys of the facade, and of a session a plugin holds: no more, no fewer. */
export const FACADE_KEYS = ["list", "changes", "create", "own"] as const
export const OWN_SESSION_KEYS = [
  "id",
  "summary",
  "send",
  "watch",
  "drafts",
  "interrupt",
  "setOptions",
  "result",
  "relocate",
  "close",
] as const

/** The core's RPCs that are mine alone, which a plugin's sources never name. */
export const FORBIDDEN_NAMES = [
  "AnswerPermission",
  "AnswerLaunch",
  "AnswerWait",
  "ApproveRuns",
  "AllowAlone",
  "AskFirst",
  "AllowOfferAlone",
  "AskOfferFirst",
  "SetPluginEnabled",
] as const

/** The sources of the plugins a project lists: the repository's and those of the examples. */
export const PLUGIN_SOURCE_GLOBS = ["plugins/*/src", "examples/*/plugins/*/src"] as const

/** The `readonly <key>` members of the first type literal that follows `opening` in `code`. */
const membersAfter = (code: string, opening: RegExp): ReadonlyArray<string> | null => {
  const found = opening.exec(code)
  if (found === null) return null
  const start = code.indexOf("{", found.index + found[0].length - 1)
  if (start < 0) return null
  let depth = 0
  let end = start
  for (let i = start; i < code.length; i++) {
    if (code[i] === "{") depth++
    if (code[i] === "}") depth--
    if (depth === 0) {
      end = i
      break
    }
  }
  const body = code.slice(start + 1, end)
  // Only the members of this literal, not of a literal nested in one of their types.
  const keys: Array<string> = []
  let nested = 0
  for (const line of body.split("\n")) {
    const member = nested === 0 ? /^\s*readonly\s+([A-Za-z_$][\w$]*)\??\s*:/.exec(line) : null
    if (member?.[1] !== undefined) keys.push(member[1])
    for (const char of line) {
      if (char === "{" || char === "(" || char === "<") nested++
      if (char === "}" || char === ")" || char === ">") nested--
    }
    // `=>` closes nothing it opened.
    nested += (line.match(/=>/g) ?? []).length
  }
  return keys
}

/** The keys of the SDK's `Sessions` and of `OwnSession`, as the facade's file declares them. */
export const facadeKeysOf = (
  text: string,
): {
  readonly sessions: ReadonlyArray<string> | null
  readonly own: ReadonlyArray<string> | null
} => {
  const code = codeOf(text)
  return {
    sessions: membersAfter(
      code,
      /export class Sessions extends Context\.Service<\s*Sessions,\s*\{/,
    ),
    own: membersAfter(code, /export interface OwnSession \{/),
  }
}

/**
 * The names a builder may spread (`...spec`, the spec a plugin gave, rebuilt field by field by the
 * core): never the core's service nor any object of its own. A spread of a parenthesized
 * expression (`...(cond ? {} : { field })`) adds the fields it writes, and is not judged.
 */
export const ALLOWED_SPREADS: ReadonlyArray<string> = ["spec"]

/** The lines where `text` spreads a name that `ALLOWED_SPREADS` does not list, as `<line>: <name>`. */
export const spreadsOf = (text: string): ReadonlyArray<string> =>
  codeOf(text)
    .split("\n")
    .flatMap((line, index) =>
      [...line.matchAll(/\.\.\.\s*([A-Za-z_$][\w$]*)/g)].flatMap((found) =>
        found[1] === undefined || ALLOWED_SPREADS.includes(found[1])
          ? []
          : [`${index + 1}: ...${found[1]}`],
      ),
    )

/** The lines of `text` that name one of `FORBIDDEN_NAMES`, comments and strings included. */
export const forbiddenNamesIn = (text: string): ReadonlyArray<string> =>
  text
    .split("\n")
    .flatMap((line, index) =>
      FORBIDDEN_NAMES.filter((name) => new RegExp(`\\b${escapeRegExp(name)}\\b`).test(line)).map(
        (name) => `${index + 1}: ${name}`,
      ),
    )
