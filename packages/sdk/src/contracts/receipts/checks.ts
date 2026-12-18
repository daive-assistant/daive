import { Schema } from "effect"
import { CheckKind } from "./Receipt.ts"

/**
 * Which commands are checks (tests, type checks, linters, builds), what their exit code says, and
 * what runs them again alone. Pure: a command is read as text, never run.
 */

/** What the project calls its checks, beyond the vocabulary (step 4). */
export const KnownChecks = Schema.Struct({
  /** `package.json`: `"verify"` → its kinds. */
  scripts: Schema.Record(Schema.String, Schema.Array(CheckKind)),
  extra: Schema.Array(Schema.Struct({ prefix: Schema.String, checks: Schema.Array(CheckKind) })),
})
export type KnownChecks = typeof KnownChecks.Type

/** The vocabulary alone. */
export const VOCABULARY_ONLY: KnownChecks = { scripts: {}, extra: [] }

/** A command as a check reads it. */
export interface ReadCommand {
  readonly checks: ReadonlyArray<CheckKind>
  /** Whether an exit of 0, and another one, is the checks' own. */
  readonly tells: { readonly pass: boolean; readonly fail: boolean }
  readonly rerun: string | null
}

/** The longest command `rerun` gives. */
const RERUN_LIMIT = 1000

type Operator = "&&" | "||" | ";" | "|" | "&" | "\n"

interface Segment {
  /** As written, trimmed. */
  readonly text: string
  /** The operator before it; `null` for the first. */
  readonly before: Operator | null
}

/** The segments of `command`, cut outside quotes and parentheses by `&&`, `||`, `;`, `|`, `&` and line breaks. */
const segmentsOf = (
  command: string,
): { readonly segments: ReadonlyArray<Segment>; readonly trailing: Operator | null } => {
  const segments: Array<Segment> = []
  let current = ""
  /** The operator after the last segment, until the next one. */
  let before: Operator | null = null
  let quote: "'" | '"' | "`" | null = null
  let depth = 0
  const cut = (operator: Operator) => {
    if (current.trim() !== "") segments.push({ text: current.trim(), before })
    before = operator
    current = ""
  }
  const end = () => {
    if (current.trim() === "") return before
    segments.push({ text: current.trim(), before })
    return null
  }
  for (let index = 0; index < command.length; index++) {
    const char = command[index] ?? ""
    const next = command[index + 1] ?? ""
    if (quote !== null) {
      current += char
      if (char === "\\" && quote !== "'") {
        current += next
        index++
      } else if (char === quote) quote = null
      continue
    }
    if (char === "\\") {
      current += char + next
      index++
      continue
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char
      current += char
      continue
    }
    if (char === "(") depth++
    if (char === ")" && depth > 0) depth--
    if (depth > 0) {
      current += char
      continue
    }
    if (char === "&" && next === "&") {
      cut("&&")
      index++
    } else if (char === "|" && next === "|") {
      cut("||")
      index++
    } else if (char === "|") {
      cut("|")
      if (next === "&") index++
    } else if (char === ";" || char === "\n") {
      cut(char === ";" ? ";" : "\n")
    } else if (char === "&") {
      // `2>&1`, `>&2`, `&>file`: a redirection, not a background job.
      const previous = current.at(-1) ?? ""
      if (previous === ">" || previous === "<" || next === ">") current += char
      else cut("&")
    } else current += char
  }
  const trailing = end()
  return { segments, trailing: segments.length === 0 ? null : trailing }
}

interface Word {
  readonly text: string
  readonly quoted: boolean
}

/** The words of a segment, quotes removed, redirections left out. */
const wordsOf = (segment: string): ReadonlyArray<Word> => {
  const words: Array<Word> = []
  let current = ""
  let quoted = false
  let started = false
  let quote: "'" | '"' | "`" | null = null
  const push = () => {
    if (started) words.push({ text: current, quoted })
    current = ""
    quoted = false
    started = false
  }
  for (let index = 0; index < segment.length; index++) {
    const char = segment[index] ?? ""
    if (quote !== null) {
      if (char === quote) quote = null
      else if (char === "\\" && quote !== "'" && index + 1 < segment.length) {
        current += segment[index + 1]
        index++
      } else current += char
      continue
    }
    if (/\s/.test(char)) {
      push()
      continue
    }
    started = true
    if (char === "'" || char === '"' || char === "`") {
      quote = char
      // A word that starts quoted is never a command's name.
      if (current === "") quoted = true
      continue
    }
    if (char === "\\" && index + 1 < segment.length) {
      current += segment[index + 1]
      index++
      continue
    }
    current += char
  }
  push()
  // Redirections: `2>&1`, `>file`, `> file`, `<in`.
  const kept: Array<Word> = []
  for (let index = 0; index < words.length; index++) {
    const word = words[index]
    if (word === undefined) continue
    if (!word.quoted && /^(\d*|&)(>>?|<)(&\d+)?$/.test(word.text)) {
      if (!/&\d+$/.test(word.text)) index++
      continue
    }
    if (!word.quoted && /^(\d*|&)(>>?|<)/.test(word.text)) continue
    kept.push(word)
  }
  return kept
}

const PACKAGE_MANAGERS: ReadonlySet<string> = new Set(["npm", "pnpm", "yarn", "bun"])
/** The options of a package manager that say where, followed by a value. */
const PLACE_WITH_VALUE: ReadonlySet<string> = new Set(["--filter", "-F", "-C", "--dir", "--prefix"])
/** Those that need none. */
const PLACE_ALONE: ReadonlySet<string> = new Set(["-r", "--recursive", "-w", "--workspace-root"])
const NEVER_CHECKS: ReadonlySet<string> = new Set(["echo", "cat", "grep", "git", "ls"])

const baseName = (word: string) => word.slice(word.lastIndexOf("/") + 1)

/** `words` from the first word after a package manager's place options. */
const afterPlace = (words: ReadonlyArray<Word>, from: number): number => {
  let at = from
  while (at < words.length) {
    const word = words[at]?.text ?? ""
    if (PLACE_WITH_VALUE.has(word)) at += 2
    else if (PLACE_ALONE.has(word) || /^--(filter|dir|prefix)=/.test(word)) at += 1
    else break
  }
  return at
}

/** `words` without what only leads a command: `VAR=x`, `time`, `timeout <n>`, `npx`, `<pm> exec`. */
const withoutHead = (words: ReadonlyArray<Word>): ReadonlyArray<Word> => {
  let at = 0
  for (;;) {
    const word = words[at]
    if (word === undefined || word.quoted) break
    const text = word.text
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(text) || text === "time") {
      at++
      continue
    }
    if (text === "timeout") {
      at++
      while ((words[at]?.text ?? "").startsWith("-")) at++
      at++
      continue
    }
    if (text === "npx" || text === "bunx") {
      at++
      while ((words[at]?.text ?? "").startsWith("-")) at++
      continue
    }
    if (PACKAGE_MANAGERS.has(text)) {
      const verb = afterPlace(words, at + 1)
      const name = words[verb]?.text
      if (name === "exec" || name === "dlx" || name === "x") {
        at = verb + 1
        while ((words[at]?.text ?? "").startsWith("-")) at++
        continue
      }
    }
    break
  }
  return words.slice(at)
}

/** The kinds of a package's script named `script`, by its name alone. */
const scriptKinds = (script: string, known: KnownChecks): ReadonlyArray<CheckKind> => {
  const declared = known.scripts[script]
  if (declared !== undefined) return declared
  if (/^test(:.+)?$/.test(script)) return ["test"]
  if (/^(typecheck|type-check)(:.+)?$/.test(script)) return ["typecheck"]
  if (/^lint(:.+)?$/.test(script)) return ["lint"]
  if (script === "build") return ["build"]
  return []
}

const TEST_TOOLS: ReadonlySet<string> = new Set([
  "vitest",
  "jest",
  "mocha",
  "ava",
  "pytest",
  "phpunit",
  "rspec",
])
const TYPECHECK_TOOLS: ReadonlySet<string> = new Set(["tsc", "vue-tsc", "mypy", "pyright"])
const LINT_TOOLS: ReadonlySet<string> = new Set(["eslint", "golangci-lint", "rubocop", "phpstan"])

/** What the words of one command (its head removed) check, by the vocabulary. */
const kindsOfWords = (
  words: ReadonlyArray<Word>,
  known: KnownChecks,
  depth = 0,
): ReadonlyArray<CheckKind> => {
  const [first, second] = words
  if (first === undefined || first.quoted) return []
  const name = baseName(first.text)
  const sub = second?.quoted === true ? undefined : second?.text
  if (NEVER_CHECKS.has(name)) return []
  if (PACKAGE_MANAGERS.has(name)) {
    const at = afterPlace(words, 1)
    const verb = words[at]
    if (verb === undefined || verb.quoted) return []
    if (verb.text === "run" || verb.text === "run-script") {
      const script = words[at + 1]
      return script === undefined || script.quoted ? [] : scriptKinds(script.text, known)
    }
    const byName = scriptKinds(verb.text, known)
    if (byName.length > 0) return byName
    // `pnpm vitest`, `yarn tsc`: a package manager runs a binary too; `npm` does not.
    return name === "npm" || depth > 0 ? [] : kindsOfWords(words.slice(at), known, depth + 1)
  }
  if (TEST_TOOLS.has(name)) return ["test"]
  if (TYPECHECK_TOOLS.has(name)) return ["typecheck"]
  if (LINT_TOOLS.has(name)) return ["lint"]
  switch (name) {
    case "node":
      return words.some((word) => word.text === "--test") ? ["test"] : []
    case "bun":
    case "deno":
    case "dotnet":
    case "playwright":
      return sub === "test" ? ["test"] : []
    case "python":
    case "python3":
      return sub === "-m" && words[2]?.text === "pytest" ? ["test"] : []
    case "go":
      if (sub === "test") return ["test"]
      if (sub === "vet") return ["typecheck"]
      if (sub === "build") return ["build"]
      return []
    case "cargo":
      if (sub === "test") return ["test"]
      if (sub === "check") return ["typecheck"]
      if (sub === "clippy") return ["lint"]
      if (sub === "build") return ["build"]
      return []
    case "mvn":
    case "gradle":
    case "gradlew":
      return words.slice(1).some((word) => word.text === "test") ? ["test"] : []
    case "make": {
      if (sub === "test") return ["test"]
      const targets = words.slice(1).filter((word) => !word.text.startsWith("-"))
      return targets.length === 0 || sub === "build" ? ["build"] : []
    }
    case "biome":
      return sub === "check" || sub === "lint" || sub === "ci" ? ["lint"] : []
    case "ruff":
      return sub === "check" ? ["lint"] : []
    case "vite":
      return sub === "build" ? ["build"] : []
    default:
      return []
  }
}

const ORDER: ReadonlyArray<CheckKind> = ["test", "typecheck", "lint", "build"]

/** What one segment checks: the vocabulary, and the project's own prefixes. */
const kindsOfSegment = (segment: string, known: KnownChecks): ReadonlyArray<CheckKind> => {
  const words = withoutHead(wordsOf(segment))
  const kinds = new Set(kindsOfWords(words, known))
  const plain = words.map((word) => word.text).join(" ")
  for (const extra of known.extra) {
    if (extra.prefix.trim() !== "" && plain.startsWith(extra.prefix.trim())) {
      for (const kind of extra.checks) kinds.add(kind)
    }
  }
  return ORDER.filter((kind) => kinds.has(kind))
}

/** Control characters, and those that turn the direction of writing. */
const HIDDEN = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u

/** A `cd <folder>` alone. */
const isCd = (segment: string) => {
  const words = wordsOf(segment)
  return words.length === 2 && words[0]?.text === "cd" && words[0].quoted === false
}

/** Which checks `command` runs, what its exit code tells of them, and what runs them alone. */
export const readCommand = (command: string, known: KnownChecks): ReadCommand => {
  const { segments, trailing } = segmentsOf(command)
  const kinds = segments.map((segment) => kindsOfSegment(segment.text, known))
  const checkAt = kinds.flatMap((found, index) => (found.length > 0 ? [index] : []))
  const all = new Set(kinds.flat())
  const checks = ORDER.filter((kind) => all.has(kind))
  if (checks.length === 0) return { checks, tells: { pass: false, fail: false }, rerun: null }

  const onlyAndAfter = (index: number) =>
    segments.slice(index + 1).every((segment) => segment.before === "&&")
  // `pnpm test &` goes to the background; `pnpm test |` pipes into the next line.
  const hangs = trailing === "&" || trailing === "|" || trailing === "||"
  const pass =
    !hangs && checkAt.every((index) => segments[index]?.before !== "||" && onlyAndAfter(index))
  const first = checkAt[0] ?? 0
  const fail = pass && kinds.slice(first).every((found) => found.length > 0)

  let rerun: string | null = null
  if (command.length <= RERUN_LIMIT) {
    const head: Array<string> = []
    for (const segment of segments) {
      if (!isCd(segment.text)) break
      head.push(segment.text)
    }
    const kept = [
      ...head,
      ...checkAt.map((index) => (segments[index]?.text ?? "").replace(/\s*2>&1/g, "").trim()),
    ]
    const unsafe = kept.some(
      (text) =>
        text.includes("$(") ||
        text.includes("`") ||
        text.includes("<") ||
        text.includes(">") ||
        HIDDEN.test(text),
    )
    rerun = unsafe ? null : kept.join(" && ")
  }
  return { checks, tells: { pass, fail }, rerun }
}
