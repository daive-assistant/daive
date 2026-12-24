/**
 * Traces: the span is the annotation. Every public method of a service of a context's
 * `application/` or `adapters/` (a file kept flat in its context is a use case or a service, as
 * `server-layers.rules.ts` places it) is an `Effect.fn("<context>.<Service>.<method>")`, so that a
 * trace shows what the server did for an action of the person without a line of logging.
 *
 * A service is built with `<Service>.of({ … })`; each entry of that object whose value is a
 * function (an arrow, a method, a local `const` that holds one, or a method of another object
 * handed over as is) must be that `Effect.fn`, named after the context, the service and the key.
 * An entry that is not a function (an `Effect`, a `Stream`, a ref) is not judged, nor a function
 * whose body is a `Stream` (`Stream.…`, `SubscriptionRef.changes(…)`): a stream that lives as long
 * as a page is not a step of a trace. A function that returns neither is listed in `UNTRACED`.
 *
 * Every context of the server is judged (`CONTEXTS`): a new one follows the rule from its first
 * service.
 */

import type { Judged } from "./idle.ts"
import { escapeRegExp, lex, type Source } from "./scan.ts"
import { CONTEXTS, placeOf, SRC } from "./server-layers.rules.ts"

export { SRC }

/** The contexts whose services are judged: every context of the server. */
export const CONVERTED: ReadonlyArray<string> = Object.keys(CONTEXTS)

/**
 * Methods left without a span on purpose, as `<context>.<Service>.<key>`, with why: one that
 * returns neither an `Effect` nor a `Stream`, or a bookkeeping step so small and so frequent that
 * its span would only hide those around it.
 */
export const UNTRACED: Readonly<Record<string, string>> = {
  "platform.ChildEnv.forScript":
    "returns a plain record (the allow-listed variables with a script's own), neither an Effect nor a Stream",
  "plugins.PluginLoader.renews":
    "returns a plain boolean (whether a renewal reloads a plugin's folder whole), neither an Effect nor a Stream",
  "platform.PluginGate.ownerOfKind":
    "returns a plain string (the plugin that registers a kind of action, `core` for the core's), neither an Effect nor a Stream",
  "sessions.TaskBooks.apply":
    "folds one message of a process into its session's book: told for every task's progress and call, its span would only hide those of the turn",
}

/**
 * Entries the reader takes for a method handed over as is (`key: other.member`) and that are a
 * field of the service, a value: the reader cannot tell a field from a method by its text.
 */
export const VALUES: Readonly<Record<string, string>> = {
  "platform.AppInfo.mode": "the mode the composition root gives (`options.mode`), a string",
  "platform.AppInfo.home": "the home's folder (`home.directory`), a string",
  "platform.DevChannel.asked":
    "what the command asks, a Stream (`Stream.never` when nobody watches)",
  "customEvents.CustomEventDrafts.changes": "the drafts, a Stream (`drafts.changes`)",
  "customEvents.CustomEventStore.folder": "the folder of the files (`files.folder`), a string",
  "schemas.SchemaDrafts.changes": "the drafts, a Stream (`drafts.changes`)",
  "spaces.SpaceDrafts.changes": "the drafts, a Stream (`drafts.changes`)",
  "schemas.SchemaStore.folder": "the folder of the files (`files.folder`), a string",
  "variables.VariableStore.folder": "the folder of the files (`files.folder`), a string",
}

/** The marks of `UNTRACED` and `VALUES` that name no entry of a service any more. */
export const staleMarks = (sources: ReadonlyArray<Source>): ReadonlyArray<string> => {
  const unmarked = traceViolations(sources, {}, {}).map((violation) => violation.message)
  return [...Object.keys(UNTRACED), ...Object.keys(VALUES)].filter(
    (name) => !unmarked.some((message) => message.startsWith(`${name} `)),
  )
}

/** The layers a service lives in. */
const SERVICE_LAYERS: ReadonlyArray<string> = ["application", "adapters"]

/** The context of a file whose services are judged, `undefined` for any other file. */
export const judgedContextOf = (path: string): string | undefined => {
  const place = placeOf(path)
  return path.startsWith(`${SRC}/`) &&
    place.kind === "context" &&
    SERVICE_LAYERS.includes(place.layer)
    ? place.context
    : undefined
}

export interface TraceViolation {
  readonly path: string
  readonly line: number
  readonly message: string
}

const lineAt = (code: string, index: number): number => code.slice(0, index).split("\n").length

/** The end (inclusive) of the bracket opened at `open`. */
const closing = (code: string, open: number): number => {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" }
  const close = pairs[code[open] ?? ""] ?? ""
  const opener = code[open] ?? ""
  let depth = 0
  for (let at = open; at < code.length; at++) {
    if (code[at] === opener) depth++
    else if (code[at] === close && --depth === 0) return at
  }
  return code.length
}

/** The top-level entries of the object literal between `open` and its closing brace. */
const entriesOf = (
  code: string,
  open: number,
): ReadonlyArray<{ readonly text: string; readonly at: number }> => {
  const end = closing(code, open)
  const entries: Array<{ text: string; at: number }> = []
  let depth = 0
  let start = open + 1
  for (let at = open + 1; at <= end; at++) {
    const c = code[at] ?? ""
    if (c === "(" || c === "{" || c === "[") depth++
    else if ((c === ")" || c === "}" || c === "]") && depth > 0) depth--
    else if ((c === "," && depth === 0) || at === end) {
      const text = code.slice(start, at)
      if (text.trim() !== "") entries.push({ text, at: start })
      start = at + 1
    }
  }
  return entries
}

const ARROW =
  /^\s*(?:async\s+)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>\s*/
const FUNCTION = /^\s*(?:async\s+)?function\b/
const MEMBER = /^\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+\s*$/
const STREAM_BODY = /^(?:Stream\s*\.|SubscriptionRef\s*\.\s*changes\b)/
const FN = /^\s*Effect\s*\.\s*fn\s*\(\s*"#(\d+)"\s*\)/

type Verdict =
  | { readonly kind: "traced"; readonly name: string }
  | { readonly kind: "not a function" }
  | { readonly kind: "stream" }
  | { readonly kind: "untraced function" }

/** What a value is, as far as tracing goes; a local `const` is followed once. */
const verdictOf = (
  value: string,
  literals: ReadonlyArray<{ readonly value: string }>,
  constOf: (name: string) => string | undefined,
  follow: boolean,
): Verdict => {
  const fn = FN.exec(value)
  if (fn !== null) return { kind: "traced", name: literals[Number(fn[1])]?.value ?? "" }
  const arrow = ARROW.exec(value)
  if (arrow !== null) {
    const body = value.slice(arrow[0].length).trim()
    return STREAM_BODY.test(body) ? { kind: "stream" } : { kind: "untraced function" }
  }
  if (FUNCTION.test(value)) return { kind: "untraced function" }
  const name = /^\s*([A-Za-z_$][\w$]*)\s*$/.exec(value)?.[1]
  if (name !== undefined && follow) {
    const held = constOf(name)
    return held === undefined
      ? { kind: "not a function" }
      : verdictOf(held, literals, constOf, false)
  }
  if (MEMBER.test(value)) return { kind: "untraced function" }
  return { kind: "not a function" }
}

/** The value a `const name =` of the file starts with, up to the end of its expression. */
const constValue = (code: string, name: string): string | undefined => {
  const match = new RegExp(`\\bconst\\s+${escapeRegExp(name)}\\s*(?::[^=]+)?=`).exec(code)
  if (match === null) return undefined
  const from = match.index + match[0].length
  // The expression ends at the first newline that is not inside a bracket, where the next line
  // does not continue it.
  let depth = 0
  for (let at = from; at < code.length; at++) {
    const c = code[at] ?? ""
    if (c === "(" || c === "{" || c === "[") depth++
    else if (c === ")" || c === "}" || c === "]") {
      if (depth === 0) return code.slice(from, at)
      depth--
    } else if (depth === 0 && c === "\n") {
      const rest = code.slice(at + 1).trimStart()
      const before = code.slice(from, at).trimEnd()
      const continued =
        /^(?:\.|\?|:|\|\||&&|=>)/.test(rest) || /(?:=>|[=?:,]|\|\||&&)$/.test(before)
      if (!continued) return code.slice(from, at)
    }
  }
  return code.slice(from)
}

/** A test next to the code builds services as it likes. */
const TEST = /\.test\.tsx?$/

/** What the rule judged of the sources (`idle.ts`): the services' files of each converted context. */
export const tracesJudged = (
  sources: ReadonlyArray<Source>,
  contexts: ReadonlyArray<string> = CONVERTED,
): ReadonlyArray<Judged> =>
  contexts.map((context) => ({
    rule: `the spans of ${context} (${SRC}/${context}, its ${SERVICE_LAYERS.join(" and ")})`,
    count: sources.filter(({ path }) => !TEST.test(path) && judgedContextOf(path) === context)
      .length,
  }))

/** The services of the judged sources whose methods are not their `Effect.fn`. */
export const traceViolations = (
  sources: ReadonlyArray<Source>,
  untraced: Readonly<Record<string, string>> = UNTRACED,
  values: Readonly<Record<string, string>> = VALUES,
): ReadonlyArray<TraceViolation> =>
  sources.flatMap(({ path, text }) => {
    const context = judgedContextOf(path)
    if (TEST.test(path) || context === undefined) return []
    const { code, literals } = lex(text)
    const found: TraceViolation[] = []
    const fail = (index: number, message: string) =>
      found.push({ path, line: lineAt(code, index), message })

    const built = new Set<string>()
    for (const match of code.matchAll(/\b([A-Z][\w$]*)\s*\.\s*of\s*\(\s*\{/g)) {
      const service = match[1] ?? ""
      built.add(service)
      const open = match.index + match[0].length - 1
      for (const entry of entriesOf(code, open)) {
        const spread = /^\s*\.\.\./.test(entry.text)
        if (spread) {
          fail(entry.at, `${service}.of: spell each method out, a spread hides what is traced`)
          continue
        }
        const method = /^\s*(?:async\s+)?\*?\s*([A-Za-z_$][\w$]*)\s*\(/.exec(entry.text)
        const keyed = /^\s*([A-Za-z_$][\w$]*)\s*:\s*/.exec(entry.text)
        const shorthand = /^\s*([A-Za-z_$][\w$]*)\s*$/.exec(entry.text)
        const key = method?.[1] ?? keyed?.[1] ?? shorthand?.[1]
        if (key === undefined) continue
        const expected = `${context}.${service}.${key}`
        if (expected in untraced || expected in values) continue
        if (method !== null && keyed === null) {
          fail(entry.at, `${expected} is a method: make it Effect.fn("${expected}")`)
          continue
        }
        const value = keyed === null ? (shorthand?.[1] ?? "") : entry.text.slice(keyed[0].length)
        const verdict = verdictOf(value, literals, (name) => constValue(code, name), true)
        if (verdict.kind === "traced" && verdict.name !== expected) {
          fail(entry.at, `${expected} is traced as "${verdict.name}": name it "${expected}"`)
        } else if (verdict.kind === "untraced function") {
          fail(entry.at, `${expected} is not traced: make it Effect.fn("${expected}")`)
        }
      }
    }

    // A service built without `.of` escapes the rule: its layer must build it with `.of`.
    for (const match of code.matchAll(
      /\bLayer\s*\.\s*(?:effect|succeed|scoped)\s*\(\s*([A-Z][\w$]*)\s*[,)]/g,
    )) {
      const service = match[1] ?? ""
      if (!built.has(service)) {
        fail(
          match.index,
          `${service}: build it with ${service}.of({ … }) so its methods are judged`,
        )
      }
    }
    return found
  })
