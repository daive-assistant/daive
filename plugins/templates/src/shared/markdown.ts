import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  type FieldType,
  type InputSpec,
  type Issue,
  isListType,
  isRequired,
  issueOf,
  type OutputSpec,
  type RecordType,
  type Text,
  textOf,
  typeAt,
  VALUE_LIMITS,
  type Value,
  valueAt,
} from "@daive/sdk/contracts"
import { TemplatesMessages } from "../messages.ts"
import { MARKDOWN_FILE, type TemplateFile, type Values } from "./template.ts"

/**
 * The language of a Markdown template, and its interpreter. It is small on purpose and computes
 * nothing: a value (`{{ inputs.app }}`), `{{#if …}}…{{else}}…{{/if}}`, and
 * `{{#each inputs.features as feature}}…{{/each}}`. The text of a template is never run as code,
 * here nor anywhere: it is cut into these pieces, which only read the values they name. What a
 * value holds is never read again as a template.
 *
 * 1. A line that holds block tags and nothing else goes whole, its line break with it. Everything
 *    else comes out as written.
 * 2. A value of several lines goes on where its line began: under its list item, in its quote, at
 *    its indentation. In a row of a table it stays on one line, its `|` escaped.
 * 3. What is not there is an empty text; a list of values is a bulleted list, an object its JSON
 *    (`textOf`, as in a workflow). `{{#if}}` does not hold for nothing, `false`, an empty text or
 *    an empty list; it does for 0.
 */

/** The most a template gives: a text of Daive's (`VALUE_LIMITS`), and what making it may take. */
export const MARKDOWN_LIMITS = {
  chars: VALUE_LIMITS.text,
  turns: 10_000,
  /** The pieces gone through, turns of `{{#each}}` included: a template cannot keep Daive busy. */
  pieces: 1_000_000,
  depth: 32,
} as const

/** What is wrong in the text, and where (1-based). */
export interface MarkdownProblem {
  readonly line: number
  readonly column: number
  /** What stands between the braces of the tag at fault; `null` when it has no end. */
  readonly tag: string | null
  readonly message: Text
}

/** A reference and where it is: `feature.name` is the head `feature` and the path `name`. */
interface Ref {
  readonly text: string
  readonly head: string
  readonly path: ReadonlyArray<string>
  readonly tag: Tag
}

interface Tag {
  readonly text: string
  readonly line: number
  readonly column: number
}

/** How the line a value is on goes on, when the value has several lines (rule 2). */
interface LineShape {
  /** What its other lines begin with. */
  readonly next: string
  /** In a row of a table. */
  readonly cell: boolean
}

type Piece =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "value"; readonly ref: Ref; readonly shape: LineShape }
  | {
      readonly kind: "if"
      readonly ref: Ref
      readonly then: Array<Piece>
      readonly otherwise: Array<Piece>
    }
  | {
      readonly kind: "each"
      readonly ref: Ref
      readonly as: string
      readonly body: Array<Piece>
    }

type Block = Extract<Piece, { readonly kind: "if" | "each" }>

/** The text of a template, read. */
export interface MarkdownTemplate {
  readonly pieces: ReadonlyArray<Piece>
  /** What does not read. What is unknown is `markdownProblems`'s to say. */
  readonly problems: ReadonlyArray<MarkdownProblem>
  /** The blocks still open at its end, from the outside in. */
  readonly open: ReadonlyArray<Block>
  /** What stands between the braces of each of its tags. */
  readonly tags: ReadonlyArray<string>
}

const REF = "[A-Za-z_][A-Za-z0-9_]*(?:\\.[A-Za-z_][A-Za-z0-9_]*)*"
const VALUE = new RegExp(`^${REF}$`)
const IF = new RegExp(`^#if\\s+(${REF})$`)
const EACH = new RegExp(`^#each\\s+(${REF})\\s+as\\s+([A-Za-z_][A-Za-z0-9_]*)$`)
const FENCE = /^\s*(?:`{3,}|~{3,})/
/** The indentation, quote marks and list marks a line begins with. */
const LINE_START = /^(?:[ \t]+|>[ \t]?|(?:[-*+]|\d{1,9}[.)])[ \t]+)*/

const isBlockTag = (text: string): boolean => /^(?:#|\/|else$)/.test(text)

/** `line` cut at its tags. */
const cut = (line: string, number: number) => {
  const parts: Array<string | Tag> = []
  let unclosed: number | null = null
  let start = 0
  for (;;) {
    const from = line.indexOf("{{", start)
    if (from === -1) break
    const to = line.indexOf("}}", from + 2)
    if (to === -1) {
      unclosed = from + 1
      break
    }
    if (from > start) parts.push(line.slice(start, from))
    parts.push({ text: line.slice(from + 2, to).trim(), line: number, column: from + 1 })
    start = to + 2
  }
  if (start < line.length) parts.push(line.slice(start))
  return { parts, unclosed }
}

/** How a line cut in `parts` goes on (rule 2), from what is written at its start. */
const shapeOf = (parts: ReadonlyArray<string | Tag>, fenced: boolean): LineShape => {
  const first = parts.find((one) => typeof one === "string" || !isBlockTag(one.text))
  if (typeof first !== "string") return { next: "", cell: false }
  const start = LINE_START.exec(first)?.[0] ?? ""
  return {
    next: start.replace(/[^\s>]/g, " "),
    cell: !fenced && first.slice(start.length).startsWith("|"),
  }
}

/** Reads the text of a template. */
export const parseMarkdown = (source: string): MarkdownTemplate => {
  const pieces: Array<Piece> = []
  const problems: Array<MarkdownProblem> = []
  const tags: Array<string> = []
  /** The blocks open now, each with the list what comes next goes in. */
  const open: Array<{ readonly block: Block; into: Array<Piece> }> = []
  const into = () => open.at(-1)?.into ?? pieces
  const wrong = ({ line, column, text }: Tag, message: Text) =>
    problems.push({ line, column, tag: text, message })
  const refOf = (text: string, tag: Tag): Ref => {
    const [head = "", ...path] = text.split(".")
    return { text, head, path, tag }
  }
  const enter = (block: Block, body: Array<Piece>, tag: Tag) => {
    if (open.length === MARKDOWN_LIMITS.depth) {
      wrong(tag, TemplatesMessages.text("markdown.tooDeep", { max: MARKDOWN_LIMITS.depth }))
    }
    // Deeper, it is read to find where it closes and left out: what goes through the pieces nests.
    if (open.length < MARKDOWN_LIMITS.depth) into().push(block)
    open.push({ block, into: body })
  }

  const read = (tag: Tag, shape: LineShape) => {
    tags.push(tag.text)
    const { text } = tag
    const [, tested] = IF.exec(text) ?? []
    const [, list, as] = EACH.exec(text) ?? []
    const held = open.at(-1)
    if (tested !== undefined) {
      const then: Array<Piece> = []
      enter({ kind: "if", ref: refOf(tested, tag), then, otherwise: [] }, then, tag)
    } else if (list !== undefined && as !== undefined) {
      const body: Array<Piece> = []
      enter({ kind: "each", ref: refOf(list, tag), as, body }, body, tag)
    } else if (text === "else") {
      if (held?.block.kind === "if" && held.into === held.block.then) {
        held.into = held.block.otherwise
      } else wrong(tag, TemplatesMessages.text("markdown.else"))
    } else if (text === "/if" || text === "/each") {
      if (held?.block.kind === text.slice(1)) open.pop()
      else wrong(tag, TemplatesMessages.text("markdown.closesNothing", { tag: text }))
    } else if (VALUE.test(text)) {
      into().push({ kind: "value", ref: refOf(text, tag), shape })
    } else wrong(tag, TemplatesMessages.text("markdown.unknownTag", { tag: text }))
  }

  let fenced = false
  const lines = source.split(/\r?\n/)
  lines.forEach((line, index) => {
    const { parts, unclosed } = cut(line, index + 1)
    if (unclosed !== null) {
      problems.push({
        line: index + 1,
        column: unclosed,
        tag: null,
        message: TemplatesMessages.text("markdown.unclosedTag"),
      })
    }
    if (FENCE.test(line)) fenced = !fenced
    const shape = shapeOf(parts, fenced)
    // Rule 1.
    const alone =
      parts.some((one) => typeof one !== "string") &&
      parts.every((one) => (typeof one === "string" ? one.trim() === "" : isBlockTag(one.text)))
    for (const part of parts) {
      if (typeof part !== "string") read(part, shape)
      else if (!alone) into().push({ kind: "text", text: part })
    }
    if (!alone && index < lines.length - 1) into().push({ kind: "text", text: "\n" })
  })
  for (const { block } of open) {
    wrong(
      block.ref.tag,
      TemplatesMessages.text("markdown.neverClosed", {
        tag: block.ref.tag.text,
        close: `/${block.kind}`,
      }),
    )
  }
  return { pieces, problems, open: open.map((one) => one.block), tags }
}

// ——— What a template may read ———

/** The heads of the values a template is given; the others are the names of its `{{#each}}`. */
export const INPUTS_HEAD = "inputs"
export const DATA_HEAD = "data"

type Script = Pick<MyScript, "outputs">

/**
 * What a template may read by each head. `null`: nothing can be said of what is under it (its
 * script is not known here).
 */
export type Scope = ReadonlyMap<string, FieldType | null>

const recordOf = (
  specs: ReadonlyArray<Pick<InputSpec | OutputSpec, "name" | "type" | "required">>,
): RecordType => ({
  record: Object.fromEntries(specs.map((one) => [one.name, one.type])),
  required: specs.filter(isRequired).map((one) => one.name),
})

/** What the template `file` may read everywhere; `script`: the one of its data, when it is known. */
export const scopeOf = (
  file: Pick<TemplateFile, "inputs" | "data">,
  script: Script | null,
): Scope => {
  const scope = new Map<string, FieldType | null>([[INPUTS_HEAD, recordOf(file.inputs)]])
  if (file.data !== undefined) {
    scope.set(DATA_HEAD, script === null ? null : recordOf(script.outputs))
  }
  return scope
}

/** The type of what `ref` reads in `scope`: `null` for what cannot be said, `undefined` for nothing. */
const typeOf = (scope: Scope, ref: Pick<Ref, "head" | "path">): FieldType | null | undefined => {
  const held = scope.get(ref.head)
  return held === undefined || held === null ? held : (typeAt(held, ref.path) ?? undefined)
}

/** `scope` in the body of `block`: an `{{#each}}` adds the name of its item. */
const scopeIn = (scope: Scope, block: Block): Scope => {
  if (block.kind === "if") return scope
  const type = typeOf(scope, block.ref)
  return new Map([
    ...scope,
    [block.as, type === null || type === undefined || !isListType(type) ? null : type.list],
  ])
}

/** What can be read where `template` ends, inside the blocks it leaves open. */
export const scopeAtEnd = (template: MarkdownTemplate, scope: Scope): Scope =>
  template.open.reduce(scopeIn, scope)

/** Everything wrong with `template` read in `scope`: what does not read, then what it names. */
export const markdownProblems = (
  template: MarkdownTemplate,
  scope: Scope,
): ReadonlyArray<MarkdownProblem> => {
  const problems = [...template.problems]
  const tell = ({ tag }: Ref, message: Text) =>
    problems.push({ line: tag.line, column: tag.column, tag: tag.text, message })
  const check = (ref: Ref, held: Scope) => {
    if (ref.head === DATA_HEAD && !held.has(DATA_HEAD)) {
      tell(ref, TemplatesMessages.text("markdown.noData"))
    } else if (ref.path.length === 0 && [INPUTS_HEAD, DATA_HEAD].includes(ref.head)) {
      tell(ref, TemplatesMessages.text("markdown.whole", { head: ref.head }))
    } else if (typeOf(held, ref) === undefined) {
      tell(ref, TemplatesMessages.text("markdown.unknownRef", { ref: ref.text }))
    } else return true
    return false
  }
  const visit = (pieces: ReadonlyArray<Piece>, held: Scope) => {
    for (const piece of pieces) {
      if (piece.kind === "text") continue
      const known = check(piece.ref, held)
      if (piece.kind === "if") {
        visit(piece.then, held)
        visit(piece.otherwise, held)
      } else if (piece.kind === "each") {
        const type = typeOf(held, piece.ref)
        if (known && type !== null && type !== undefined && !isListType(type)) {
          tell(piece.ref, TemplatesMessages.text("markdown.notList", { ref: piece.ref.text }))
        }
        if (held.has(piece.as) || piece.as === DATA_HEAD) {
          tell(piece.ref, TemplatesMessages.text("markdown.nameTaken", { name: piece.as }))
        }
        visit(piece.body, scopeIn(held, piece))
      }
    }
  }
  visit(template.pieces, scope)
  return problems.toSorted((a, b) => a.line - b.line || a.column - b.column)
}

/** The problems as issues of the template, each at its place in the file (`src/index.md:4:1`). */
export const markdownIssues = (
  text: string,
  file: Pick<TemplateFile, "inputs" | "data">,
  script: Script | null,
): ReadonlyArray<Issue> =>
  markdownProblems(parseMarkdown(text), scopeOf(file, script)).map((one) =>
    issueOf(one.message, `${MARKDOWN_FILE}:${one.line}:${one.column}`),
  )

// ——— The text it gives ———

/** What a template gives: its text, or why it has none. It is never cut. */
export type RenderedMarkdown =
  | { readonly _tag: "Text"; readonly text: string }
  | { readonly _tag: "Failed"; readonly message: Text }

const holds = (value: Value): boolean =>
  !(
    value === null ||
    value === false ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  )

/** `value` as the text of a template, on a line of this shape (rules 2 and 3). */
const writtenOn = ({ next, cell }: LineShape, value: Value): string => {
  const text = textOf(value)
  if (cell)
    return text
      .trim()
      .replace(/\s*\r?\n\s*/g, " ")
      .replace(/(?<!\\)\|/g, "\\|")
  if (next === "" || !text.includes("\n")) return text
  const [first = "", ...others] = text.split(/\r?\n/)
  return [first, ...others.map((line) => (line === "" ? next.trimEnd() : next + line))].join("\n")
}

/** The text `template` gives with these values. Its problems are not looked at again. */
export const renderMarkdown = (
  template: MarkdownTemplate,
  values: { readonly inputs: Values; readonly data: Values },
): RenderedMarkdown => {
  /** What a name holds, with what was read of it already: a long list is gone through once. */
  interface Held {
    readonly value: Value
    readonly read: Map<string, Value>
  }
  const heldOf = (value: Value): Held => ({ value, read: new Map() })
  const parts: Array<string> = []
  let chars = 0
  let turns = 0
  let pieces = 0
  let failure: Text | null = null

  const read = (names: ReadonlyMap<string, Held>, ref: Ref): Value => {
    const held = names.get(ref.head)
    if (held === undefined) return null
    const before = held.read.get(ref.text)
    if (before !== undefined) return before
    const found = valueAt(held.value, ref.path)
    const value = Array.isArray(found) ? found.filter((one) => one !== null) : found
    held.read.set(ref.text, value)
    return value
  }
  const write = (text: string) => {
    chars += text.length
    if (chars > MARKDOWN_LIMITS.chars) {
      failure = TemplatesMessages.text("markdown.tooLong", { max: MARKDOWN_LIMITS.chars })
    } else parts.push(text)
  }
  const go = (body: ReadonlyArray<Piece>, names: ReadonlyMap<string, Held>) => {
    for (const piece of body) {
      pieces += 1
      if (pieces > MARKDOWN_LIMITS.pieces) {
        failure = TemplatesMessages.text("markdown.tooManyTurns", { max: MARKDOWN_LIMITS.turns })
      }
      if (failure !== null) return
      if (piece.kind === "text") write(piece.text)
      else if (piece.kind === "value") write(writtenOn(piece.shape, read(names, piece.ref)))
      else if (piece.kind === "if") {
        go(holds(read(names, piece.ref)) ? piece.then : piece.otherwise, names)
      } else {
        const list = read(names, piece.ref)
        for (const item of Array.isArray(list) ? list : []) {
          turns += 1
          if (turns > MARKDOWN_LIMITS.turns) {
            failure = TemplatesMessages.text("markdown.tooManyTurns", {
              max: MARKDOWN_LIMITS.turns,
            })
          }
          if (failure !== null) return
          go(piece.body, new Map([...names, [piece.as, heldOf(item)]]))
        }
      }
    }
  }
  go(
    template.pieces,
    new Map([
      [INPUTS_HEAD, heldOf(values.inputs)],
      [DATA_HEAD, heldOf(values.data)],
    ]),
  )
  return failure === null
    ? { _tag: "Text", text: parts.join("") }
    : { _tag: "Failed", message: failure }
}
