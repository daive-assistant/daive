/**
 * The tokens of a Markdown prompt with `{{ name }}` (or a skill's `$name`) placeholders, v0's highlighter (`highlight.ts`):
 * headings, list markers, inline code, bold, a `/skill`, fenced blocks, and the placeholders apart.
 * The texts of the tokens, put back together, give the source again, so that an editor can lay
 * them out under a textarea, character for character.
 */

export type MarkdownTokenKind =
  | "text"
  | "heading"
  | "code"
  | "strong"
  | "skill"
  | "marker"
  | "placeholder"

export interface MarkdownToken {
  readonly kind: MarkdownTokenKind
  readonly text: string
  /** For a placeholder: the name it holds, trimmed. */
  readonly name?: string
  /** For a placeholder: one the syntax always knows (`$ARGUMENTS`, `${CLAUDE_SKILL_DIR}`). */
  readonly builtin?: boolean
}

/**
 * How a text names its placeholders: Daive's `{{ name }}` (`braces`), or a Claude Code skill's
 * `$name`, `$ARGUMENTS`, `$ARGUMENTS[N]`, `$N` and `${NAME}` (`dollar`), where `\$` is a dollar.
 */
export type PlaceholderSyntax = "braces" | "dollar"

/** `{{ name }}`. */
const BRACES = /\{\{\s*([^{}]*?)\s*\}\}/g

/**
 * An escaped dollar (no token), then the forms Claude Code always expands (`$ARGUMENTS`,
 * `$ARGUMENTS[N]`, `$N`), then `${NAME}`, then `$name`.
 */
const DOLLAR =
  /\\\$|\$(?:(ARGUMENTS(?:\[\d+\])?(?![\w])|\d+(?![\w]))|\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g

/** The placeholder `match` is, `null` for an escaped dollar. */
const placeholderOf = (syntax: PlaceholderSyntax, match: RegExpExecArray): MarkdownToken | null => {
  const text = match[0]
  if (syntax === "braces") return { kind: "placeholder", text, name: match[1] ?? "" }
  if (text.startsWith("\\")) return null
  const [, always, braced, plain] = match
  if (always !== undefined) return { kind: "placeholder", text, name: always, builtin: true }
  if (braced !== undefined) {
    return braced.startsWith("CLAUDE_")
      ? { kind: "placeholder", text, name: braced, builtin: true }
      : { kind: "placeholder", text, name: braced }
  }
  return { kind: "placeholder", text, name: plain ?? "" }
}

/** `text` as tokens of `kind`, its placeholders apart. */
const withPlaceholders = (
  kind: MarkdownTokenKind,
  text: string,
  syntax: PlaceholderSyntax,
): Array<MarkdownToken> => {
  const tokens: Array<MarkdownToken> = []
  let start = 0
  const pattern = new RegExp(syntax === "braces" ? BRACES : DOLLAR)
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const placeholder = placeholderOf(syntax, match)
    if (placeholder === null) continue
    if (match.index > start) tokens.push({ kind, text: text.slice(start, match.index) })
    tokens.push(placeholder)
    start = match.index + match[0].length
  }
  if (start < text.length) tokens.push({ kind, text: text.slice(start) })
  return tokens
}

/** Inline code, bold text, and a skill called by its `/name`. */
const INLINE = /`[^`\n]+`|\*\*[^*\n]+\*\*|(?<=^|[\s("'«])\/[A-Za-z][\w:.-]*/g

const inline = (text: string, syntax: PlaceholderSyntax): Array<MarkdownToken> => {
  const tokens: Array<MarkdownToken> = []
  let start = 0
  for (const match of text.matchAll(INLINE)) {
    const at = match.index
    if (at > start) tokens.push(...withPlaceholders("text", text.slice(start, at), syntax))
    const kind = match[0].startsWith("`") ? "code" : match[0].startsWith("*") ? "strong" : "skill"
    tokens.push(...withPlaceholders(kind, match[0], syntax))
    start = at + match[0].length
  }
  if (start < text.length) tokens.push(...withPlaceholders("text", text.slice(start), syntax))
  return tokens
}

/** The tokens of `source`, Markdown with placeholders written in `syntax`. */
export const tokenizeMarkdown = (
  source: string,
  syntax: PlaceholderSyntax = "braces",
): ReadonlyArray<MarkdownToken> => {
  const tokens: Array<MarkdownToken> = []
  let fenced = false
  source.split("\n").forEach((line, index) => {
    if (index > 0) tokens.push({ kind: "text", text: "\n" })
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      tokens.push(...withPlaceholders("code", line, syntax))
      return
    }
    if (fenced) {
      tokens.push(...withPlaceholders("code", line, syntax))
      return
    }
    if (/^\s{0,3}#{1,6}(\s|$)/.test(line)) {
      tokens.push(...withPlaceholders("heading", line, syntax))
      return
    }
    const marker = /^(\s*)([-*+]|\d+[.)]|>)(\s+)/.exec(line)
    if (marker !== null) {
      const [whole, indent = "", symbol = "", space = ""] = marker
      if (indent !== "") tokens.push({ kind: "text", text: indent })
      tokens.push({ kind: "marker", text: symbol })
      tokens.push({ kind: "text", text: space })
      tokens.push(...inline(line.slice(whole.length), syntax))
      return
    }
    tokens.push(...inline(line, syntax))
  })
  return tokens.filter((token) => token.text !== "")
}

/** `tokens` cut into lines, a token across lines split in as many. */
export const linesOfTokens = (
  tokens: ReadonlyArray<MarkdownToken>,
): ReadonlyArray<ReadonlyArray<MarkdownToken>> => {
  const lines: Array<Array<MarkdownToken>> = [[]]
  for (const token of tokens) {
    token.text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([])
      if (part !== "") lines.at(-1)?.push({ ...token, text: part })
    })
  }
  return lines
}
