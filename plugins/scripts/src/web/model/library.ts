/**
 * The modules the editor's functions explorer lists: each module's source
 * (`ListScriptTypes`) read for what it exports, with the signature and the JSDoc the module wrote
 * (every exported symbol is documented, its types in the module itself). A light
 * reader of TypeScript, not a compiler: it knows the shapes these modules are written in
 * (exported functions, objects of functions, classes, interfaces and types). Pure.
 */

// ——— Tokens ———

type TokenKind = "word" | "punct" | "string" | "doc" | "number"

interface Token {
  readonly kind: TokenKind
  readonly value: string
  readonly start: number
  readonly end: number
  /** A line break comes before it. */
  readonly newline: boolean
}

const REGEX_AFTER = new Set([
  "(",
  ",",
  "=",
  ":",
  "[",
  "!",
  "&",
  "|",
  "?",
  "{",
  "}",
  ";",
  "+",
  "-",
  "*",
  "%",
  "<",
  ">",
  "~",
  "^",
  "=>",
  "&&",
  "||",
  "??",
])
const REGEX_KEYWORDS = new Set([
  "return",
  "typeof",
  "case",
  "do",
  "else",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "yield",
  "await",
])
const PUNCTS = ["=>", "...", "?.", "??", "&&", "||", "==", "!=", "<=", ">="]

const isWordStart = (c: string) => /[A-Za-z_$]/.test(c)
const isWord = (c: string) => /[A-Za-z0-9_$]/.test(c)

/** The end of the string that starts at `i` with its quote. */
const stringEnd = (source: string, i: number): number => {
  const quote = source[i]
  let at = i + 1
  while (at < source.length && source[at] !== quote) {
    if (source[at] === "\\") at++
    else if (source[at] === "\n") break
    at++
  }
  return at + 1
}

/** The end of the template that starts at `i` with its backtick, its `${…}` included. */
const templateEnd = (source: string, i: number): number => {
  let at = i + 1
  while (at < source.length && source[at] !== "`") {
    if (source[at] === "\\") at += 2
    else if (source[at] === "$" && source[at + 1] === "{") at = expressionEnd(source, at + 2)
    else at++
  }
  return at + 1
}

/** The end of an expression inside `${`, after its closing brace. */
const expressionEnd = (source: string, i: number): number => {
  let depth = 1
  let at = i
  while (at < source.length && depth > 0) {
    const c = source[at] as string
    if (c === "'" || c === '"') at = stringEnd(source, at)
    else if (c === "`") at = templateEnd(source, at)
    else {
      if (c === "{") depth++
      else if (c === "}") depth--
      at++
    }
  }
  return at
}

/** The source's tokens, comments left out but doc comments (`/** … *\/`). */
export const tokenize = (source: string): ReadonlyArray<Token> => {
  const tokens: Array<Token> = []
  let i = 0
  let newline = true
  const push = (kind: TokenKind, start: number, end: number) => {
    tokens.push({ kind, value: source.slice(start, end), start, end, newline })
    newline = false
  }
  while (i < source.length) {
    const c = source[i] as string
    if (c === "\n") {
      newline = true
      i++
    } else if (/\s/.test(c)) i++
    else if (c === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++
    } else if (c === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2)
      const stop = end === -1 ? source.length : end + 2
      if (source[i + 2] === "*" && source[i + 3] !== "/") {
        const wasNewline: boolean = newline
        push("doc", i, stop)
        newline = wasNewline
      }
      if (source.slice(i, stop).includes("\n")) newline = true
      i = stop
    } else if (c === "'" || c === '"') {
      const end = stringEnd(source, i)
      push("string", i, end)
      i = end
    } else if (c === "`") {
      const end = templateEnd(source, i)
      push("string", i, end)
      i = end
    } else if (isWordStart(c)) {
      let end = i + 1
      while (end < source.length && isWord(source[end] as string)) end++
      push("word", i, end)
      i = end
    } else if (/[0-9]/.test(c)) {
      let end = i + 1
      while (end < source.length && /[0-9A-Za-z_.]/.test(source[end] as string)) end++
      push("number", i, end)
      i = end
    } else if (c === "/") {
      const previous = tokens.at(-1)
      const regex =
        previous === undefined ||
        (previous.kind === "punct" && REGEX_AFTER.has(previous.value)) ||
        (previous.kind === "word" && REGEX_KEYWORDS.has(previous.value))
      if (regex) {
        let end = i + 1
        let inClass = false
        while (end < source.length && source[end] !== "\n") {
          const d = source[end]
          if (d === "\\") end++
          else if (d === "[") inClass = true
          else if (d === "]") inClass = false
          else if (d === "/" && !inClass) break
          end++
        }
        end++
        while (end < source.length && /[a-z]/.test(source[end] as string)) end++
        push("string", i, end)
        i = end
      } else {
        push("punct", i, i + 1)
        i++
      }
    } else {
      const long = PUNCTS.find((one) => source.startsWith(one, i))
      const end = i + (long?.length ?? 1)
      push("punct", i, end)
      i = end
    }
  }
  return tokens
}

// ——— Doc comments ———

/** A doc comment read: its text, its examples, what it says of each parameter. */
export interface DocComment {
  readonly text: string
  readonly examples: ReadonlyArray<string>
  readonly params: Readonly<Record<string, string>>
  readonly deprecated: boolean
}

const NO_DOC: DocComment = { text: "", examples: [], params: {}, deprecated: false }

/** `/** … *\/` as its text and tags; the indentation of examples kept. */
export const readDoc = (comment: string | undefined): DocComment => {
  if (comment === undefined) return NO_DOC
  const lines = comment
    .replace(/^\/\*\*/, "")
    .replace(/\*\/$/, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\* ?/, ""))
  const text: Array<string> = []
  const examples: Array<string> = []
  const params: Record<string, string> = {}
  let deprecated = false
  let current: { tag: string; lines: Array<string> } | null = null
  const close = () => {
    if (current === null) return
    const body = current.lines.join("\n").replace(/^\n+|\s+$/g, "")
    if (current.tag === "example")
      examples.push(...fencesOf(body).codes, ...(hasFence(body) ? [] : [body]))
    else if (current.tag === "param") {
      const match = /^\{[^}]*\}\s*/.exec(body)
      const rest = match === null ? body : body.slice(match[0].length)
      const [name = "", ...words] = rest.split(/\s+/)
      params[name.replace(/^\[|\]$/g, "").split("=")[0] ?? name] = words
        .join(" ")
        .replace(/^-\s*/, "")
    } else if (current.tag === "deprecated") deprecated = true
    current = null
  }
  for (const line of lines) {
    const tag = /^@(\w+)\s?(.*)$/.exec(line.trim())
    if (tag !== null) {
      close()
      current = { tag: tag[1] ?? "", lines: tag[2] === "" ? [] : [tag[2] ?? ""] }
      if (current.tag === "deprecated") deprecated = true
    } else if (current !== null) current.lines.push(line)
    else text.push(line)
  }
  close()
  // A fenced block in the text is an example too (`daive:core` writes them so).
  const fenced = fencesOf(text.join("\n"))
  return {
    text: fenced.rest.replace(/\n{3,}/g, "\n\n").trim(),
    examples: [...fenced.codes, ...examples],
    params,
    deprecated,
  }
}

const FENCE = /```[\w-]*\n([\s\S]*?)\n?```/g

const hasFence = (text: string): boolean => /```/.test(text)

/** The fenced code blocks of `text`, and the text without them. */
const fencesOf = (text: string): { readonly codes: Array<string>; readonly rest: string } => {
  const codes: Array<string> = []
  const rest = text.replace(FENCE, (_, code: string) => {
    codes.push(code.replace(/\s+$/, ""))
    return ""
  })
  return { codes, rest }
}

/**
 * The first sentence of a doc's text, on one line: what a row of the explorer says. A sentence
 * ends at a `.`, `:` or `;` followed by a space, outside parentheses and code spans.
 */
export const summaryOf = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim()
  let depth = 0
  let code = false
  for (let index = 0; index < flat.length; index += 1) {
    const char = flat[index]
    if (char === "`") code = !code
    else if (code) continue
    else if (char === "(") depth += 1
    else if (char === ")") depth = Math.max(0, depth - 1)
    else if (depth === 0 && ".:;".includes(char ?? "") && (flat[index + 1] ?? " ") === " ") {
      return `${flat.slice(0, index)}.`
    }
  }
  return flat
}

// ——— Exports ———

export type EntryKind = "function" | "method" | "property" | "value" | "type"

/** A parameter of a function, as a snippet asks it. */
export interface Parameter {
  readonly name: string
  readonly optional: boolean
}

/** Something a module exports, or a member of what it exports. */
export interface LibraryEntry {
  readonly kind: EntryKind
  readonly name: string
  /** `mergeRequests`, `mergeRequests.discussions`, a class's name; `null` at the module's top. */
  readonly owner: string | null
  /** As the module wrote it: `get(reference: string): Promise<MergeRequest>`. */
  readonly signature: string
  readonly doc: DocComment
  readonly parameters: ReadonlyArray<Parameter>
  readonly async: boolean
  /** A value called as a tagged template (`` $`git status` ``). */
  readonly tagged: boolean
  /** A member of a class: it is called on an object of it. */
  readonly instance: boolean
}

/** A part of a module as the explorer groups it. */
export interface LibraryGroup {
  readonly kind: "functions" | "namespace" | "class" | "types"
  /** The namespace's or the class's name; `""` for the module's own functions and its types. */
  readonly name: string
  readonly doc: DocComment
  readonly entries: ReadonlyArray<LibraryEntry>
}

/** A module of the library, read. */
export interface LibraryOutline {
  readonly specifier: string
  readonly doc: DocComment
  readonly groups: ReadonlyArray<LibraryGroup>
}

/** The tokens from `open` (a bracket) to its closing one: the index after it. */
const closingOf = (tokens: ReadonlyArray<Token>, open: number): number => {
  let depth = 0
  for (let at = open; at < tokens.length; at++) {
    const value = (tokens[at] as Token).kind === "punct" ? (tokens[at] as Token).value : ""
    if (value === "{" || value === "(" || value === "[") depth++
    else if (value === "}" || value === ")" || value === "]") {
      depth--
      if (depth === 0) return at + 1
    }
  }
  return tokens.length
}

const TYPE_CONTINUES = new Set([":", "|", "&", ",", "<", "=>", "extends", "keyof", "typeof"])

/**
 * Where a function's body starts after its parameters (`at`: after their `)`): past a return type
 * that may hold braces or a function type of its own (`Promise<{ a: string }>`, `() => void`).
 * The index of the body's `{`, of the arrow's `=>`, or of what ends a declaration without body.
 */
const bodyOf = (tokens: ReadonlyArray<Token>, at: number): number => {
  const first = tokens[at]
  if (first === undefined || first.value === "{" || first.value === "=>") return at
  if (first.value !== ":") return at
  let angle = 0
  let previous = ":"
  for (let i = at + 1; i < tokens.length; i++) {
    const token = tokens[i] as Token
    const value = token.value
    if (token.kind === "punct") {
      if (value === "<") angle++
      else if (value === ">") angle--
      else if (value === "=>" && angle === 0 && previous !== ")") return i
      else if (value === "{" && angle === 0 && !TYPE_CONTINUES.has(previous)) return i
      else if (value === ";" && angle === 0) return i
      else if (value === "{" || value === "(" || value === "[") {
        i = closingOf(tokens, i) - 1
        previous = value === "(" ? ")" : "}"
        continue
      }
    }
    previous = value
  }
  return tokens.length
}

/** The parameters of the parenthesised list from `open`. */
const parametersOf = (tokens: ReadonlyArray<Token>, open: number): ReadonlyArray<Parameter> => {
  const close = closingOf(tokens, open) - 1
  const found: Array<Parameter> = []
  let start = open + 1
  let depth = 0
  let angle = 0
  for (let at = open + 1; at <= close; at++) {
    const value = (tokens[at] as Token).value
    if (value === "(" || value === "{" || value === "[") depth++
    else if (value === ")" || value === "}" || value === "]") depth--
    else if (value === "<") angle++
    else if (value === ">") angle--
    if ((value === "," && depth === 0 && angle === 0) || at === close) {
      const part = tokens.slice(start, at)
      start = at + 1
      const first = part[0]
      if (first === undefined) continue
      const rest = first.value === "..." ? part.slice(1) : part
      const head = rest[0]
      const name =
        head === undefined
          ? "args"
          : head.value === "{"
            ? "options"
            : head.value === "["
              ? "items"
              : head.value
      let level = 0
      let defaulted = false
      for (const one of part) {
        if (one.value === "(" || one.value === "{" || one.value === "[" || one.value === "<")
          level++
        else if (one.value === ")" || one.value === "}" || one.value === "]" || one.value === ">")
          level--
        else if (one.value === "=" && level === 0) defaulted = true
      }
      const optional = defaulted || rest[1]?.value === "?" || first.value === "..."
      found.push({ name, optional })
    }
  }
  return found
}

/** Past the type parameters at `at` (`<T = unknown>`), when there are some. */
const pastTypeParameters = (tokens: ReadonlyArray<Token>, at: number): number => {
  if (tokens[at]?.value !== "<") return at
  let angle = 0
  for (let i = at; i < tokens.length; i++) {
    const value = (tokens[i] as Token).value
    if (value === "<") angle++
    else if (value === ">") {
      angle--
      if (angle === 0) return i + 1
    } else if (value === "=>") continue
  }
  return at
}

interface Reader {
  readonly source: string
  readonly tokens: ReadonlyArray<Token>
}

/** A function or a method from its name at `nameAt`, its parameters' `(` at `open`. */
const callableAt = (
  reader: Reader,
  nameAt: number,
  open: number,
  isAsync: boolean,
): {
  readonly signature: string
  readonly next: number
  readonly entry: Omit<LibraryEntry, "kind" | "name" | "owner" | "doc" | "instance" | "tagged">
} => {
  const { source, tokens } = reader
  const afterParams = closingOf(tokens, open)
  const body = bodyOf(tokens, afterParams)
  const end =
    body > afterParams ? (tokens[body - 1] as Token).end : (tokens[afterParams - 1] as Token).end
  const signature = source
    .slice((tokens[nameAt] as Token).start, end)
    // A member of an object type on its own line gets its `;` back once on one line.
    .replace(/([^{,(|&\s])[^\S\n]*\n\s*(?=[^})|&\s])/g, "$1; ")
    .replace(/\s+/g, " ")
    .replace(/\( /g, "(")
    .replace(/,? \)/g, ")")
    .trim()
  const token = tokens[body]
  const next =
    token === undefined
      ? tokens.length
      : token.value === "{"
        ? closingOf(tokens, body)
        : token.value === "=>"
          ? skipExpression(tokens, body + 1)
          : body + 1
  return {
    signature,
    next,
    entry: {
      signature,
      parameters: parametersOf(tokens, open),
      async: isAsync || /\):\s*Promise</.test(signature),
    },
  }
}

/** Past an expression (an arrow's body, a property's value): to the `,` `;` or closing bracket of its level. */
const skipExpression = (tokens: ReadonlyArray<Token>, at: number): number => {
  let i = at
  while (i < tokens.length) {
    const token = tokens[i] as Token
    if (token.kind === "punct") {
      if (token.value === "{" || token.value === "(" || token.value === "[") {
        i = closingOf(tokens, i)
        continue
      }
      if (
        token.value === "," ||
        token.value === ";" ||
        token.value === "}" ||
        token.value === ")" ||
        token.value === "]"
      ) {
        return i
      }
    }
    // A new statement on its own line at the top, or the doc comment of the next one.
    if (
      i > at &&
      (token.kind === "doc" ||
        (token.newline &&
          token.kind === "word" &&
          (token.value === "export" || token.value === "const" || token.value === "function")))
    ) {
      return i
    }
    i++
  }
  return i
}

/** The members of the object literal whose `{` is at `open`, as entries of `owner`. */
const objectMembers = (
  reader: Reader,
  open: number,
  owner: string,
  groups: Array<LibraryGroup>,
): ReadonlyArray<LibraryEntry> => {
  const { tokens } = reader
  const close = closingOf(tokens, open) - 1
  const entries: Array<LibraryEntry> = []
  let i = open + 1
  let doc: string | undefined
  while (i < close) {
    const token = tokens[i] as Token
    if (token.kind === "doc") {
      doc = token.value
      i++
      continue
    }
    if (token.value === ",") {
      i++
      continue
    }
    let at = i
    let isAsync = false
    let getter = false
    if (token.value === "async" && tokens[at + 1]?.value !== "(" && tokens[at + 1]?.value !== ":") {
      isAsync = true
      at++
    }
    if (
      (tokens[at]?.value === "get" || tokens[at]?.value === "set") &&
      tokens[at + 1]?.kind === "word" &&
      tokens[at + 2]?.value === "("
    ) {
      getter = tokens[at]?.value === "get"
      if (!getter) {
        i = closingOf(tokens, at + 2)
        i = tokens[i]?.value === "{" ? closingOf(tokens, i) : i
        doc = undefined
        continue
      }
      at++
    }
    if (tokens[at]?.value === "*") at++
    const name = tokens[at]
    if (name === undefined || (name.kind !== "word" && name.kind !== "string")) {
      i = skipExpression(tokens, i + 1)
      doc = undefined
      continue
    }
    const key = name.kind === "string" ? name.value.slice(1, -1) : name.value
    const open = pastTypeParameters(tokens, at + 1)
    const after = tokens[open]?.value
    const read = readDoc(doc)
    doc = undefined
    if (after === "(") {
      const callable = callableAt(reader, at, open, isAsync)
      entries.push({
        kind: getter ? "property" : "method",
        name: key,
        owner,
        doc: read,
        instance: false,
        tagged: false,
        ...callable.entry,
        ...(getter ? { signature: getterSignature(callable.signature), parameters: [] } : {}),
      })
      i = callable.next
    } else if (after === ":") {
      const value = at + 2
      const first = tokens[value]
      const arrowAt = arrowStart(tokens, value)
      if (first?.value === "{") {
        const nested = `${owner}.${key}`
        const members = objectMembers(reader, value, nested, groups)
        groups.push({ kind: "namespace", name: nested, doc: read, entries: members })
        i = closingOf(tokens, value)
      } else if (arrowAt !== -1 && isArrow(tokens, arrowAt)) {
        const callable = callableAt(reader, arrowAt, arrowAt, first?.value === "async")
        entries.push({
          kind: "method",
          name: key,
          owner,
          doc: read,
          instance: false,
          tagged: false,
          ...callable.entry,
          signature: `${key}${callable.signature}`,
        })
        i = callable.next
      } else {
        const end = skipExpression(tokens, value)
        entries.push({
          kind: "property",
          name: key,
          owner,
          doc: read,
          instance: false,
          tagged: false,
          signature: key,
          parameters: [],
          async: false,
        })
        i = end
      }
    } else {
      // A shorthand (`{ exec, git }`): what it names is listed where it is declared.
      i = skipExpression(tokens, at + 1)
    }
  }
  return entries
}

/** The `(` of an arrow function's parameters from a value at `at` (`async <T>(…) =>`), or -1. */
const arrowStart = (tokens: ReadonlyArray<Token>, at: number): number => {
  const from = tokens[at]?.value === "async" ? at + 1 : at
  const open = pastTypeParameters(tokens, from)
  return tokens[open]?.value === "(" ? open : -1
}

/** A getter's signature as a property's: `id(): number` → `id: number`, `id()` → `id`. */
const getterSignature = (signature: string) =>
  signature.replace(/\(\)\s*:/, ":").replace(/\(\)$/, "")

/** Whether the parentheses at `open` are an arrow function's parameters. */
const isArrow = (tokens: ReadonlyArray<Token>, open: number): boolean => {
  const after = closingOf(tokens, open)
  const body = bodyOf(tokens, after)
  return tokens[body]?.value === "=>"
}

const MODIFIERS = new Set(["public", "readonly", "static", "override", "declare", "abstract"])

/** The public members of the class whose `{` is at `open`. */
const classMembers = (reader: Reader, open: number, owner: string): ReadonlyArray<LibraryEntry> => {
  const { tokens, source } = reader
  const close = closingOf(tokens, open) - 1
  const entries: Array<LibraryEntry> = []
  let i = open + 1
  let doc: string | undefined
  while (i < close) {
    const token = tokens[i] as Token
    if (token.kind === "doc") {
      doc = token.value
      i++
      continue
    }
    if (token.value === ";") {
      i++
      continue
    }
    let at = i
    let hidden = false
    let isStatic = false
    let isAsync = false
    let getter = false
    while (
      tokens[at] !== undefined &&
      (tokens[at + 1]?.kind === "word" || tokens[at + 1]?.value === "#") &&
      (MODIFIERS.has((tokens[at] as Token).value) ||
        (tokens[at] as Token).value === "private" ||
        (tokens[at] as Token).value === "protected")
    ) {
      const value = (tokens[at] as Token).value
      if (value === "private" || value === "protected") hidden = true
      if (value === "static") isStatic = true
      at++
    }
    if (tokens[at]?.value === "async" && tokens[at + 1]?.kind === "word") {
      isAsync = true
      at++
    }
    if (
      (tokens[at]?.value === "get" || tokens[at]?.value === "set") &&
      tokens[at + 1]?.kind === "word" &&
      tokens[at + 2]?.value === "("
    ) {
      getter = tokens[at]?.value === "get"
      if (!getter) hidden = true
      at++
    }
    // A private member (`#data`, `async #call()`, `get #args()`): read past, never listed.
    if (tokens[at]?.value === "#") {
      hidden = true
      at++
    } else if (
      ["async", "get", "set"].includes(tokens[at]?.value ?? "") &&
      tokens[at + 1]?.value === "#"
    ) {
      hidden = true
      at += 2
    }
    const name = tokens[at]
    const read = readDoc(doc)
    doc = undefined
    if (name === undefined) break
    if (name.value === "constructor") hidden = true
    const open = pastTypeParameters(tokens, at + 1)
    const after = tokens[open]?.value
    if (after === "(") {
      const callable = callableAt(reader, at, open, isAsync)
      if (!hidden && name.kind === "word") {
        entries.push({
          kind: getter ? "property" : "method",
          name: name.value,
          owner,
          doc: read,
          instance: !isStatic,
          tagged: false,
          ...callable.entry,
          ...(getter
            ? { signature: getterSignature(callable.signature), parameters: [], async: false }
            : {}),
        })
      }
      i = callable.next
    } else {
      // A field: to the next member, a line below.
      let end = at + 1
      while (end < close) {
        const one = tokens[end] as Token
        if (one.value === "{" || one.value === "(" || one.value === "[") {
          end = closingOf(tokens, end)
          continue
        }
        if (one.value === ";" || (one.newline && end > at + 1 && one.kind !== "punct")) break
        end++
      }
      if (!hidden && name.kind === "word" && after !== "=") {
        const last = tokens[end - 1] as Token
        entries.push({
          kind: "property",
          name: name.value,
          owner,
          doc: read,
          instance: !isStatic,
          tagged: false,
          signature: source
            .slice(name.start, last.end)
            .replace(/\s+/g, " ")
            .replace(/^readonly /, ""),
          parameters: [],
          async: false,
        })
      }
      i = end
    }
  }
  return entries
}

/** The name of an exported interface that is called as a tagged template. */
const taggedInterfaces = (source: string): ReadonlySet<string> => {
  const found = new Set<string>()
  for (const match of source.matchAll(/export interface (\w+)[^{]*\{([\s\S]*?)\n\}/g)) {
    if (/\(\s*\w+\s*:\s*TemplateStringsArray/.test(match[2] ?? "")) found.add(match[1] ?? "")
  }
  return found
}

/** What the module `source` exports, read for the explorer. */
export const outlineOf = (specifier: string, source: string): LibraryOutline => {
  const tokens = tokenize(source)
  const reader: Reader = { source, tokens }
  const groups: Array<LibraryGroup> = []
  const functions: Array<LibraryEntry> = []
  const types: Array<LibraryEntry> = []
  const tagged = taggedInterfaces(source)
  const firstDoc = tokens[0]?.kind === "doc" ? readDoc(tokens[0].value) : NO_DOC
  let moduleDocUsed = false
  let i = 0
  let doc: string | undefined
  let depth = 0
  while (i < tokens.length) {
    const token = tokens[i] as Token
    if (token.kind === "doc") {
      if (depth === 0) doc = token.value
      i++
      continue
    }
    if (
      token.kind === "punct" &&
      (token.value === "{" || token.value === "(" || token.value === "[")
    ) {
      i = closingOf(tokens, i)
      doc = undefined
      continue
    }
    if (token.value !== "export" || token.kind !== "word") {
      if (token.kind === "word" && token.newline) doc = token.value === "export" ? doc : undefined
      i++
      continue
    }
    // The module's own doc is the first comment, unless it documents the first export.
    if (doc === tokens[0]?.value && tokens[0]?.kind === "doc") moduleDocUsed = true
    const read = readDoc(doc)
    doc = undefined
    let at = i + 1
    const word = tokens[at]?.value
    if (word === "default" || word === "*" || word === "{" || word === "declare") {
      // Past the punctuation that ends it; the next statement, or its doc, is read from where it starts.
      const end = skipExpression(tokens, at + 1)
      i = tokens[end]?.kind === "punct" ? end + 1 : end
      continue
    }
    let isAsync = false
    if (word === "async") {
      isAsync = true
      at++
    }
    const keyword = tokens[at]?.value
    const name = tokens[at + 1]
    if (name === undefined) break
    if (keyword === "function") {
      const nameAt = tokens[at + 1]?.value === "*" ? at + 2 : at + 1
      const open = pastTypeParameters(tokens, nameAt + 1)
      const callable = callableAt(reader, nameAt, open, isAsync)
      functions.push({
        kind: "function",
        name: (tokens[nameAt] as Token).value,
        owner: null,
        doc: read,
        instance: false,
        tagged: false,
        ...callable.entry,
      })
      i = callable.next
    } else if (keyword === "const" || keyword === "let") {
      let eq = at + 2
      let annotation = ""
      if (tokens[eq]?.value === ":") {
        const start = eq + 1
        while (eq < tokens.length && tokens[eq]?.value !== "=") {
          if (["{", "(", "["].includes((tokens[eq] as Token).value)) eq = closingOf(tokens, eq)
          else eq++
        }
        annotation = source
          .slice((tokens[start] as Token).start, (tokens[eq - 1] as Token).end)
          .trim()
      }
      const value = eq + 1
      const first = tokens[value]
      const arrowAt = arrowStart(tokens, value)
      if (first?.value === "{") {
        const members = objectMembers(reader, value, name.value, groups)
        groups.push({ kind: "namespace", name: name.value, doc: read, entries: members })
        i = closingOf(tokens, value)
      } else if (arrowAt !== -1 && isArrow(tokens, arrowAt)) {
        const callable = callableAt(reader, arrowAt, arrowAt, first?.value === "async")
        functions.push({
          kind: "function",
          name: name.value,
          owner: null,
          doc: read,
          instance: false,
          tagged: false,
          ...callable.entry,
          signature: `${name.value}${callable.signature}`,
        })
        i = callable.next
      } else {
        // The module itself as one object (`daive: Daive`): its parts are listed one by one.
        const isModuleItself =
          annotation !== "" && annotation.toLowerCase() === name.value.toLowerCase()
        if (!isModuleItself) {
          functions.push({
            kind: "value",
            name: name.value,
            owner: null,
            doc: read,
            instance: false,
            tagged: tagged.has(annotation),
            signature: annotation === "" ? name.value : `${name.value}: ${annotation}`,
            parameters: [],
            async: false,
          })
        }
        i = skipExpression(tokens, value)
      }
    } else if (keyword === "class") {
      const open = tokens.findIndex((one, index) => index > at && one.value === "{")
      groups.push({
        kind: "class",
        name: name.value,
        doc: read,
        entries: classMembers(reader, open, name.value),
      })
      i = closingOf(tokens, open)
    } else if (keyword === "interface" || keyword === "type") {
      const head = source.slice((tokens[at] as Token).start, name.end)
      types.push({
        kind: "type",
        name: name.value,
        owner: null,
        doc: read,
        instance: false,
        tagged: false,
        signature: head,
        parameters: [],
        async: false,
      })
      if (keyword === "interface") {
        const open = tokens.findIndex((one, index) => index > at && one.value === "{")
        i = closingOf(tokens, open)
      } else {
        i = skipExpression(tokens, at + 2)
        // A union over several lines: to the next statement.
        while (i < tokens.length && !(tokens[i] as Token).newline) i++
      }
    } else {
      i = at + 1
    }
    depth = 0
  }
  const all: Array<LibraryGroup> = [
    ...(functions.length === 0
      ? []
      : [{ kind: "functions" as const, name: "", doc: NO_DOC, entries: functions }]),
    ...groups.filter((group) => group.entries.length > 0),
    ...(types.length === 0
      ? []
      : [{ kind: "types" as const, name: "", doc: NO_DOC, entries: types }]),
  ]
  return { specifier, doc: moduleDocUsed ? NO_DOC : firstDoc, groups: all }
}

// ——— Snippets ———

/** `MergeRequest` → `mergeRequest`: the name an object of a class goes by in a snippet. */
const instanceNameOf = (owner: string) => `${owner.slice(0, 1).toLowerCase()}${owner.slice(1)}`

/** What a snippet stands on: the module's import, or the `daive` argument (the core's own functions). */
export type SnippetVia = "import" | "daive"

/**
 * The snippet a click on `entry` inserts (VS Code's syntax: Tab goes from one required
 * parameter to the next), and the name it needs imported, when it needs one.
 */
export const snippetOf = (
  entry: LibraryEntry,
  via: SnippetVia,
): { readonly snippet: string; readonly imports: string | null } => {
  const root = entry.owner === null ? entry.name : (entry.owner.split(".")[0] as string)
  const path = entry.owner === null ? entry.name : `${entry.owner}.${entry.name}`
  const target = entry.instance
    ? `\${1:${instanceNameOf(entry.owner ?? "value")}}.${entry.name}`
    : via === "daive"
      ? `daive.${path}`
      : path
  const offset = entry.instance ? 1 : 0
  const imports = entry.instance || via === "daive" || entry.kind === "type" ? null : root
  if (entry.kind === "type") return { snippet: entry.name, imports: null }
  if (entry.tagged) return { snippet: `await ${target}\`\${${offset + 1}:command}\`$0`, imports }
  if (entry.kind === "property" || entry.kind === "value")
    return { snippet: `${target}$0`, imports }
  const required = entry.parameters.filter((one) => !one.optional)
  const args =
    required.length === 0
      ? entry.parameters.length === 0
        ? ""
        : `$${offset + 1}`
      : required.map((one, index) => `\${${offset + index + 1}:${one.name}}`).join(", ")
  return { snippet: `${entry.async ? "await " : ""}${target}(${args})$0`, imports }
}

/** Whether the default export of `code` takes the `daive` argument (the core's functions on it). */
export const takesDaive = (code: string): boolean =>
  /export\s+default\s+(?:async\s+)?(?:function\s*\w*\s*)?\(\s*[^),]*,\s*daive\b/.test(code)

// ——— Search ———

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/** The outline with only what matches `query` (its name, its owner, its doc), every word. */
export const searchOutline = (outline: LibraryOutline, query: string): LibraryOutline => {
  const words = fold(query)
    .split(/\s+/)
    .filter((one) => one !== "")
  if (words.length === 0) return outline
  const matches = (entry: LibraryEntry) => {
    const haystack = fold(
      `${outline.specifier} ${entry.owner ?? ""} ${entry.name} ${entry.signature} ${entry.doc.text}`,
    )
    return words.every((word) => haystack.includes(word))
  }
  return {
    ...outline,
    groups: outline.groups
      .map((group) => ({ ...group, entries: group.entries.filter(matches) }))
      .filter((group) => group.entries.length > 0),
  }
}

/** How many functions and members an outline lists, types left out. */
export const countOf = (outline: LibraryOutline): number =>
  outline.groups
    .filter((group) => group.kind !== "types")
    .reduce((n, group) => n + group.entries.length, 0)
