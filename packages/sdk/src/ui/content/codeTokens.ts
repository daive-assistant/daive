/**
 * Highlighting for the code of a script (v0's `highlight.ts`, its `sh` and TypeScript parts, and a
 * Python one): each tokenizer cuts the source into tokens whose texts, put back together, give the
 * source again, so that an editor lays them out under a transparent textarea.
 */

export type TokenKind =
  | "text"
  | "comment"
  | "string"
  | "variable"
  | "keyword"
  | "command"
  | "operator"
  | "flag"
  | "number"

export interface Token {
  readonly kind: TokenKind
  readonly text: string
}

/**
 * The languages a script is written in: `sh`, Node (`ts`, JavaScript too) and Python; and `json`,
 * for a document edited as text.
 */
export type CodeLanguage = "sh" | "ts" | "python" | "json"

/** Scripts have no `{{ }}` placeholders: kept from v0's tokenizer as a no-op. */
const placeholderAt = (_source: string, _index: number): Token | null => null

/** `text` as one token of `kind`. */
const withPlaceholders = (kind: TokenKind, text: string, _quoted = false): Array<Token> => [
  { kind, text },
]

// ── sh ──────────────────────────────────────────────────────────────────────────────────────────

const KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "for",
  "while",
  "until",
  "do",
  "done",
  "case",
  "esac",
  "in",
  "function",
  "select",
  "!",
  "{",
  "}",
])

/** The keywords after which a command starts, e.g. `then git pull`. */
const BEFORE_COMMAND = new Set(["if", "then", "else", "elif", "while", "until", "do", "!", "{"])

/** A redirection, e.g. `>`, `2>&1` or `<<`. */
const REDIRECTION = /\d*(?:>>|>&|<&|<<|>|<)(?:&?\d+-?)?/y
/** A control operator, after which a command starts, e.g. `&&` or `|`. */
const CONTROL = /&&|\|\||;;|[|;&()]/y
/** What ends a word, unless quoted. */
const WORD_END = /[\s;&|()<>"'`$]/

/** The variable or substitution `$…` starting at `index`, e.g. `$HOME`, `${x:-y}` or `$(`. */
const variableAt = (source: string, index: number): string => {
  const next = source[index + 1] ?? ""
  if (next === "{") {
    const end = source.indexOf("}", index)
    return end === -1 ? source.slice(index) : source.slice(index, end + 1)
  }
  if (next === "(") return source.startsWith("$((", index) ? "$((" : "$("
  const name = /[A-Za-z_]\w*|[0-9?@#$!*-]/y
  name.lastIndex = index + 1
  const match = name.exec(source)
  return match === null ? "$" : `$${match[0]}`
}

/** A double-quoted string starting at `index`, with its variables and placeholders apart. */
const doubleQuoted = (source: string, index: number): { tokens: Array<Token>; end: number } => {
  const tokens: Array<Token> = []
  let text = '"'
  let position = index + 1
  const flush = () => {
    if (text !== "") tokens.push({ kind: "string", text })
    text = ""
  }
  while (position < source.length) {
    const char = source[position] ?? ""
    if (char === "\\") {
      text += source.slice(position, position + 2)
      position += 2
    } else if (char === '"') {
      text += char
      position++
      break
    } else if (char === "$") {
      const variable = variableAt(source, position)
      if (variable === "$") {
        text += char
        position++
        continue
      }
      flush()
      tokens.push({ kind: "variable", text: variable })
      position += variable.length
    } else {
      const placeholder = placeholderAt(source, position)
      if (placeholder === null) {
        text += char
        position++
        continue
      }
      flush()
      tokens.push(placeholder)
      position += placeholder.text.length
    }
  }
  flush()
  return { tokens, end: position }
}

const tokenizeShell = (source: string): Array<Token> => {
  const tokens: Array<Token> = []
  let index = 0
  // Whether the next word is a command, e.g. after a newline, `&&` or `then`.
  let commandStart = true
  const sticky = (regex: RegExp) => {
    regex.lastIndex = index
    return regex.exec(source)?.[0] ?? null
  }

  while (index < source.length) {
    const char = source[index] ?? ""
    const placeholder = placeholderAt(source, index)
    if (placeholder !== null) {
      tokens.push(placeholder)
      index += placeholder.text.length
      commandStart = false
      continue
    }
    if (char === "\n") {
      tokens.push({ kind: "text", text: char })
      index++
      commandStart = true
      continue
    }
    if (char === " " || char === "\t") {
      const spaces = /[ \t]+/y
      spaces.lastIndex = index
      const text = spaces.exec(source)?.[0] ?? char
      tokens.push({ kind: "text", text })
      index += text.length
      continue
    }
    if (char === "\\") {
      // A line continuation leaves the command going on.
      const text = source.slice(index, index + 2)
      tokens.push({ kind: text === "\\\n" ? "operator" : "text", text })
      index += text.length
      if (text !== "\\\n") commandStart = false
      continue
    }
    if (char === "#") {
      const end = source.indexOf("\n", index)
      const text = end === -1 ? source.slice(index) : source.slice(index, end)
      tokens.push({ kind: "comment", text })
      index += text.length
      continue
    }
    if (char === "'") {
      const end = source.indexOf("'", index + 1)
      const text = end === -1 ? source.slice(index) : source.slice(index, end + 1)
      tokens.push(...withPlaceholders("string", text, true))
      index += text.length
      commandStart = false
      continue
    }
    if (char === '"') {
      const string = doubleQuoted(source, index)
      tokens.push(...string.tokens)
      index = string.end
      commandStart = false
      continue
    }
    if (char === "$") {
      const text = variableAt(source, index)
      tokens.push({ kind: "variable", text })
      index += text.length
      // A command substitution starts a command.
      commandStart = text === "$(" || text === "$(("
      continue
    }
    if (char === "`") {
      tokens.push({ kind: "operator", text: char })
      index++
      commandStart = true
      continue
    }
    const redirection = sticky(REDIRECTION)
    if (redirection !== null && /[<>]/.test(redirection)) {
      tokens.push({ kind: "operator", text: redirection })
      index += redirection.length
      continue
    }
    const control = sticky(CONTROL)
    if (control !== null) {
      tokens.push({ kind: "operator", text: control })
      index += control.length
      commandStart = control !== ")"
      continue
    }

    // A word, up to a character that ends it or a placeholder.
    let end = index
    while (end < source.length) {
      const at = source[end] ?? ""
      if (WORD_END.test(at) || placeholderAt(source, end) !== null) break
      end++
    }
    const word = source.slice(index, Math.max(end, index + 1))
    index += word.length
    const assignment = commandStart ? /^([A-Za-z_]\w*)=/.exec(word) : null
    if (assignment?.[1] !== undefined) {
      // `NAME=value cmd`: the command comes after.
      tokens.push({ kind: "variable", text: assignment[1] })
      tokens.push({ kind: "operator", text: "=" })
      if (word.length > assignment[0].length) {
        tokens.push({ kind: "string", text: word.slice(assignment[0].length) })
      }
    } else if (KEYWORDS.has(word) && (commandStart || word === "in")) {
      tokens.push({ kind: "keyword", text: word })
      commandStart = BEFORE_COMMAND.has(word)
    } else if (commandStart) {
      tokens.push({ kind: "command", text: word })
      commandStart = false
    } else if (word.startsWith("-")) {
      tokens.push({ kind: "flag", text: word })
    } else {
      tokens.push({ kind: /^\d+$/.test(word) ? "number" : "text", text: word })
    }
  }
  return tokens
}

// ── TypeScript ──────────────────────────────────────────────────────────────────────────────────

const TS_KEYWORDS = new Set([
  "as",
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "default",
  "delete",
  "do",
  "else",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "from",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "of",
  "return",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "type",
  "typeof",
  "undefined",
  "var",
  "while",
])

/** A comment, a string, a number, a word or an operator, at the position the regex is set to. */
const TS_TOKEN =
  /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\[\s\S]|[^`\\])*`?)|(\d[\d_]*(?:\.\d+)?)|([A-Za-z_$][\w$]*)|(=>|[=!<>]=?=?|&&|\|\||\?\?|[-+*/%&|^~?:])/y

/** An opening parenthesis after a word, at the position the regex is set to: a call. */
const CALL = /\s*\(/y

/**
 * TypeScript, enough to read a script of a workflow: comments, strings, numbers, keywords, and
 * the functions it calls.
 */
const tokenizeTypeScript = (source: string): Array<Token> => {
  const tokens: Array<Token> = []
  let index = 0
  while (index < source.length) {
    TS_TOKEN.lastIndex = index
    const match = TS_TOKEN.exec(source)
    if (match === null) {
      // Spaces and punctuation, put together: the whole run at once, so that a line of others'
      // diff made of them reads in linear time.
      const start = index
      do {
        index++
        TS_TOKEN.lastIndex = index
      } while (index < source.length && !TS_TOKEN.test(source))
      tokens.push({ kind: "text", text: source.slice(start, index) })
      continue
    }
    const [text, comment, string, number, word] = match
    CALL.lastIndex = index + text.length
    const called = word !== undefined && CALL.test(source)
    const kind: TokenKind =
      comment !== undefined
        ? "comment"
        : string !== undefined
          ? "string"
          : number !== undefined
            ? "number"
            : word === undefined
              ? "operator"
              : TS_KEYWORDS.has(word)
                ? "keyword"
                : called
                  ? "command"
                  : "text"
    tokens.push({ kind, text })
    index += text.length
  }
  return tokens
}

// ── Python ──────────────────────────────────────────────────────────────────────────────────────

const PY_KEYWORDS = new Set([
  "and",
  "as",
  "assert",
  "async",
  "await",
  "break",
  "class",
  "continue",
  "def",
  "del",
  "elif",
  "else",
  "except",
  "False",
  "finally",
  "for",
  "from",
  "global",
  "if",
  "import",
  "in",
  "is",
  "lambda",
  "None",
  "nonlocal",
  "not",
  "or",
  "pass",
  "raise",
  "return",
  "True",
  "try",
  "while",
  "with",
  "yield",
])

/** A comment, a string, a number, a word or an operator, at the position the regex is set to. */
const PY_TOKEN =
  /(#[^\n]*)|((?:[rbfRBF]{1,2})?(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|'(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?))|(\d[\d_]*(?:\.\d+)?)|([A-Za-z_][\w]*)|(==|!=|<=|>=|->|[-+*/%&|^~<>=:@])/y

/** Python, enough to read a script: comments, strings, numbers, keywords, calls. */
const tokenizePython = (source: string): Array<Token> => {
  const tokens: Array<Token> = []
  let index = 0
  while (index < source.length) {
    PY_TOKEN.lastIndex = index
    const match = PY_TOKEN.exec(source)
    if (match === null) {
      const start = index
      do {
        index++
        PY_TOKEN.lastIndex = index
      } while (index < source.length && !PY_TOKEN.test(source))
      tokens.push({ kind: "text", text: source.slice(start, index) })
      continue
    }
    const [text, comment, string, number, word] = match
    CALL.lastIndex = index + text.length
    const called = word !== undefined && CALL.test(source)
    const kind: TokenKind =
      comment !== undefined
        ? "comment"
        : string !== undefined
          ? "string"
          : number !== undefined
            ? "number"
            : word === undefined
              ? "operator"
              : PY_KEYWORDS.has(word)
                ? "keyword"
                : called
                  ? "command"
                  : "text"
    tokens.push({ kind, text })
    index += text.length
  }
  return tokens
}

// ── JSON ────────────────────────────────────────────────────────────────────────────────────────

/** A string, a number, a word, or punctuation, at the position the regex is set to. */
const JSON_TOKEN =
  /("(?:\\.|[^"\\\n])*"?)|(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)|(true|false|null)|([{}[\],:])/y

/** A key: a string followed by a colon. */
const JSON_KEY = /\s*:/y

/** JSON: keys, strings, numbers, `true`, `false` and `null`, punctuation. */
const tokenizeJson = (source: string): Array<Token> => {
  const tokens: Array<Token> = []
  let index = 0
  while (index < source.length) {
    JSON_TOKEN.lastIndex = index
    const match = JSON_TOKEN.exec(source)
    if (match === null) {
      const start = index
      do {
        index++
        JSON_TOKEN.lastIndex = index
      } while (index < source.length && !JSON_TOKEN.test(source))
      tokens.push({ kind: "text", text: source.slice(start, index) })
      continue
    }
    const [text, string, number, word] = match
    JSON_KEY.lastIndex = index + text.length
    const kind: TokenKind =
      string !== undefined
        ? JSON_KEY.test(source)
          ? "flag"
          : "string"
        : number !== undefined
          ? "number"
          : word !== undefined
            ? "keyword"
            : "operator"
    tokens.push({ kind, text })
    index += text.length
  }
  return tokens
}

/** The tokens of `source`, written in `language`. */
export const tokenize = (language: CodeLanguage, source: string): ReadonlyArray<Token> => {
  switch (language) {
    case "sh":
      return tokenizeShell(source)
    case "ts":
      return tokenizeTypeScript(source)
    case "python":
      return tokenizePython(source)
    case "json":
      return tokenizeJson(source)
  }
}

const FENCE_LANGUAGES: ReadonlyMap<string, CodeLanguage> = new Map([
  ...["sh", "bash", "shell", "zsh", "console"].map((name) => [name, "sh"] as const),
  ...["ts", "tsx", "typescript", "js", "jsx", "javascript", "mjs", "cjs"].map(
    (name) => [name, "ts"] as const,
  ),
  ...["json", "jsonc"].map((name) => [name, "json"] as const),
  ...["py", "python"].map((name) => [name, "python"] as const),
])

/**
 * The language to color a fenced block in, from its info string (v0's `fenceLanguage`): `null`
 * for one not known, or none, and the code is shown plain.
 */
export const fenceLanguage = (info: string | null | undefined): CodeLanguage | null =>
  FENCE_LANGUAGES.get(fenceName(info)) ?? null

/** The language a fence names, from its info string: its first word, in lower case (`ts title="a"` → `ts`). */
export const fenceName = (info: string | null | undefined): string =>
  info?.trim().split(/\s+/)[0]?.toLowerCase() ?? ""

// ── Monaco's grammars ───────────────────────────────────────────────────────────────────────────

/** A language Monaco knows, as `monaco.languages.getLanguages()` gives it. */
export interface MonacoLanguage {
  readonly id: string
  readonly aliases?: ReadonlyArray<string> | undefined
  readonly extensions?: ReadonlyArray<string> | undefined
  readonly filenames?: ReadonlyArray<string> | undefined
}

/**
 * The Monaco language a fence names (`rust`, `rs`, `Dockerfile`), by its id, an alias, an
 * extension or a file name; `null` for none, or plain text.
 */
export const monacoLanguage = (
  name: string,
  languages: ReadonlyArray<MonacoLanguage>,
): string | null => {
  if (name === "") return null
  const lower = (values: ReadonlyArray<string> | undefined) =>
    (values ?? []).some((value) => value.toLowerCase() === name)
  const found = languages.find(
    (language) =>
      language.id === name ||
      lower(language.aliases) ||
      lower(language.extensions?.map((extension) => extension.replace(/^\./, ""))) ||
      lower(language.filenames),
  )
  return found === undefined || found.id === "plaintext" ? null : found.id
}

/** A Monarch token type's first part (`keyword` of `keyword.flow.python`) as the kind it is drawn in. */
const MONACO_KINDS: ReadonlyMap<string, TokenKind> = new Map([
  ["comment", "comment"],
  ["string", "string"],
  ["regexp", "string"],
  ["number", "number"],
  ["constant", "number"],
  ["keyword", "keyword"],
  ["tag", "keyword"],
  ["metatag", "keyword"],
  ["type", "flag"],
  ["namespace", "flag"],
  ["key", "flag"],
  ["predefined", "command"],
  ["annotation", "command"],
  ["function", "command"],
  ["variable", "variable"],
  ["delimiter", "operator"],
  ["operator", "operator"],
  ["operators", "operator"],
])

/** The kind a Monarch token type is drawn in: `attribute.value.html` a string, `attribute.name` a type. */
export const monacoKind = (type: string): TokenKind => {
  const [head = "", second = ""] = type.split(".")
  if (head === "attribute") return second === "value" ? "string" : "flag"
  return MONACO_KINDS.get(head) ?? "text"
}

/**
 * A line cut where Monaco's tokens start (`monaco.editor.tokenize`), each part in its kind, the
 * parts of one kind side by side put together: their texts give the line again.
 */
export const monacoLine = (
  line: string,
  tokens: ReadonlyArray<{ readonly offset: number; readonly type: string }>,
): ReadonlyArray<Token> => {
  const cut: Array<Token> = []
  tokens.forEach((token, index) => {
    const text = line.slice(token.offset, tokens[index + 1]?.offset ?? line.length)
    if (text === "") return
    const kind = monacoKind(token.type)
    const last = cut.at(-1)
    if (last?.kind === kind) cut[cut.length - 1] = { kind, text: last.text + text }
    else cut.push({ kind, text })
  })
  const first = tokens[0]?.offset ?? line.length
  return first > 0 ? [{ kind: "text", text: line.slice(0, first) }, ...cut] : cut
}

/** `tokens` cut into lines, a token across lines split in as many. */
export const linesOf = (tokens: ReadonlyArray<Token>): ReadonlyArray<ReadonlyArray<Token>> => {
  const lines: Array<Array<Token>> = [[]]
  for (const token of tokens) {
    token.text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([])
      if (part !== "") lines.at(-1)?.push({ ...token, text: part })
    })
  }
  return lines
}
