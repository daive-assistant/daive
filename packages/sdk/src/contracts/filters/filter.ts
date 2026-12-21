import type { Text } from "../values/Text.ts"
import { FiltersMessages } from "./messages.ts"

/**
 * A filter of conditions on a kind of thing a plugin lists (a forge's merge requests, a tracker's
 * issues), the one language of the views and the filters the person makes: conditions joined by
 * AND and OR, grouped by parentheses, each negated or not. Written as text (`label:backend AND
 * (author:bob OR author:alice) AND NOT draft`) or built with the editor (`FilterDialog`, the SDK's
 * web part): both are the same tree, and the text is what is stored. A plugin declares its fields
 * once (`FilterGrammar`) and says what each reads of one of its things (`FilterSubject`). Pure,
 * read by the servers of the plugins (which views and filters a thing is in) and by the web (the
 * editor, its preview).
 */

/**
 * How a field compares: `path` a path or a folder above it (`team` holds `team/api`), `person` a
 * username (`me` is the person), `label` one of its labels, `choice` one of a fixed list, `flag`
 * yes or no (no value), `contains` a part of the text, `glob` a name with `*`, `number` with `:`,
 * `>` or `<`.
 */
export type ConditionType =
  | "path"
  | "person"
  | "label"
  | "choice"
  | "flag"
  | "contains"
  | "glob"
  | "number"

/**
 * A field a condition reads: its name in the text and its type. A name starts with a letter or
 * `_`, then letters, digits, `_` and `.` (`review.findings.count`); the text reads it in any case.
 */
export interface FilterField {
  readonly name: string
  readonly type: ConditionType
  /** The values a `choice` field takes, as the text writes them. */
  readonly choices?: ReadonlyArray<string> | undefined
}

/** The fields of a kind's filters, in the order the editor offers them. */
export interface FilterGrammar {
  readonly fields: ReadonlyArray<FilterField>
}

export type CompareOp = "is" | "gt" | "lt"

export interface FilterCondition {
  readonly _tag: "Condition"
  readonly field: string
  readonly op: CompareOp
  /** `""` for a flag. */
  readonly value: string
  readonly not: boolean
}

export interface FilterGroup {
  readonly _tag: "Group"
  readonly op: "and" | "or"
  readonly not: boolean
  readonly items: ReadonlyArray<FilterNode>
}

export type FilterNode = FilterCondition | FilterGroup

/** The filter that keeps everything: an empty AND. */
export const EMPTY_FILTER: FilterGroup = { _tag: "Group", op: "and", not: false, items: [] }

/** The field `name` of `grammar`. */
export const fieldOf = (grammar: FilterGrammar, name: string): FilterField | undefined =>
  grammar.fields.find((one) => one.name === name)

/** A condition on `field`: a flag takes no value. */
export const condition = (
  grammar: FilterGrammar,
  field: string,
  value = "",
  more: Partial<Pick<FilterCondition, "op" | "not">> = {},
): FilterCondition => ({
  _tag: "Condition",
  field,
  op: more.op ?? "is",
  value: fieldOf(grammar, field)?.type === "flag" ? "" : value,
  not: more.not ?? false,
})

/** Why a text is not a filter, and where (the offset of the token it stops at). */
export interface FilterError {
  readonly message: Text
  readonly at: number
}

export type ParsedFilter =
  | { readonly _tag: "Ok"; readonly filter: FilterGroup }
  | { readonly _tag: "Error"; readonly error: FilterError }

// ——— Text → tree ———

type Token =
  | { readonly _tag: "Open"; readonly at: number }
  | { readonly _tag: "Close"; readonly at: number }
  | { readonly _tag: "And" | "Or" | "Not"; readonly at: number }
  | { readonly _tag: "Word"; readonly text: string; readonly at: number }

const KEYWORDS: Readonly<Record<string, "And" | "Or" | "Not">> = {
  and: "And",
  or: "Or",
  not: "Not",
}

class Failure {
  readonly error: FilterError
  constructor(error: FilterError) {
    this.error = error
  }
}

const fail = (message: Text, at: number): never => {
  throw new Failure({ message, at })
}

/** The words, parentheses and keywords of `text`; a quoted part keeps its spaces and parentheses. */
const tokensOf = (text: string): ReadonlyArray<Token> => {
  const tokens: Array<Token> = []
  let i = 0
  while (i < text.length) {
    const char = text[i] ?? ""
    if (/\s/.test(char)) {
      i++
      continue
    }
    if (char === "(") {
      tokens.push({ _tag: "Open", at: i })
      i++
      continue
    }
    if (char === ")") {
      tokens.push({ _tag: "Close", at: i })
      i++
      continue
    }
    const start = i
    let word = ""
    while (i < text.length && !/[\s()]/.test(text[i] ?? "")) {
      if (text[i] === '"') {
        const open = i
        i++
        while (i < text.length && text[i] !== '"') {
          if (text[i] === "\\" && i + 1 < text.length) i++
          i++
        }
        if (i >= text.length) fail(FiltersMessages.text("error.quote"), open)
        i++
        word += text.slice(open, i)
        continue
      }
      word += text[i]
      i++
    }
    const keyword = KEYWORDS[word.toLowerCase()]
    tokens.push(
      keyword === undefined
        ? { _tag: "Word", text: word, at: start }
        : { _tag: keyword, at: start },
    )
  }
  return tokens
}

const unquote = (value: string): string =>
  value.startsWith('"') && value.endsWith('"') && value.length >= 2
    ? value.slice(1, -1).replace(/\\(.)/g, "$1")
    : value

const FLAG_VALUES: Readonly<Record<string, boolean>> = {
  yes: true,
  true: true,
  no: false,
  false: false,
}

/** One word as a condition: `field:value`, `field>3`, `-field:value`, `draft`. */
const conditionOf = (grammar: FilterGrammar, word: string, at: number): FilterCondition => {
  const negated = word.startsWith("-") && word.length > 1
  const body = negated ? word.slice(1) : word
  const match = /^([A-Za-z_][A-Za-z0-9_.]*)(?:([:><])(.*))?$/s.exec(body)
  if (match === null) return fail(FiltersMessages.text("error.condition", { word }), at)
  const name = (match[1] ?? "").toLowerCase()
  const field = fieldOf(grammar, name)
  if (field === undefined) return fail(FiltersMessages.text("error.field", { field: name }), at)
  const sign = match[2]
  const value = unquote(match[3] ?? "")
  if (field.type === "flag") {
    if (sign === undefined) return condition(grammar, name, "", { not: negated })
    const flag = sign === ":" ? FLAG_VALUES[value.toLowerCase()] : undefined
    if (flag === undefined) {
      return fail(FiltersMessages.text("error.value", { field: name, value }), at)
    }
    return condition(grammar, name, "", { not: negated !== !flag })
  }
  if (sign === undefined || value === "") {
    return fail(FiltersMessages.text("error.noValue", { field: name }), at)
  }
  if (sign !== ":" && field.type !== "number") {
    return fail(FiltersMessages.text("error.compare", { field: name }), at)
  }
  if (field.type === "number" && !/^\d+$/.test(value)) {
    return fail(FiltersMessages.text("error.value", { field: name, value }), at)
  }
  if (field.choices !== undefined) {
    const found = field.choices.find((one) => one.toLowerCase() === value.toLowerCase())
    if (found === undefined) {
      return fail(FiltersMessages.text("error.value", { field: name, value }), at)
    }
    return condition(grammar, name, found, { not: negated })
  }
  return condition(grammar, name, value, {
    op: sign === ">" ? "gt" : sign === "<" ? "lt" : "is",
    not: negated,
  })
}

const negate = (node: FilterNode): FilterNode => ({ ...node, not: !node.not })

/** A group of one item is the item; an un-negated group inside one of the same op is its items. */
const groupOf = (op: "and" | "or", items: ReadonlyArray<FilterNode>): FilterNode => {
  const flat = items.flatMap((item) =>
    item._tag === "Group" && !item.not && item.op === op ? item.items : [item],
  )
  const [only] = flat
  return flat.length === 1 && only !== undefined
    ? only
    : { _tag: "Group", op, not: false, items: flat }
}

/** A filter at the top is a group: a lone condition is a group of one. */
export const asGroup = (node: FilterNode): FilterGroup =>
  node._tag === "Group" ? node : { _tag: "Group", op: "and", not: false, items: [node] }

const wordOf = (token: Token): string => {
  switch (token._tag) {
    case "Open":
      return "("
    case "Close":
      return ")"
    case "Word":
      return token.text
    default:
      return token._tag.toUpperCase()
  }
}

/**
 * The filter `text` writes in `grammar`, or why it is not one. `AND` binds tighter than `OR`; two
 * conditions side by side are joined by `AND`; `NOT` or a leading `-` negates. Keywords in any
 * case. An empty text keeps everything.
 */
export const parseFilter = (grammar: FilterGrammar, text: string): ParsedFilter => {
  try {
    const tokens = tokensOf(text)
    let i = 0
    const peek = () => tokens[i]
    const endAt = text.length

    const unary = (): FilterNode => {
      const token = peek()
      if (token === undefined) return fail(FiltersMessages.text("error.end"), endAt)
      switch (token._tag) {
        case "Not":
          i++
          return negate(unary())
        case "Open": {
          i++
          const inner = or()
          const close = peek()
          if (close?._tag !== "Close") {
            return fail(FiltersMessages.text("error.unclosed"), close?.at ?? endAt)
          }
          i++
          return inner
        }
        case "Word":
          i++
          return conditionOf(grammar, token.text, token.at)
        default:
          return fail(FiltersMessages.text("error.unexpected", { word: wordOf(token) }), token.at)
      }
    }

    const and = (): FilterNode => {
      const items = [unary()]
      for (;;) {
        const token = peek()
        if (token?._tag === "And") {
          i++
          items.push(unary())
        } else if (token?._tag === "Word" || token?._tag === "Open" || token?._tag === "Not") {
          items.push(unary())
        } else {
          return groupOf("and", items)
        }
      }
    }

    const or = (): FilterNode => {
      const items = [and()]
      while (peek()?._tag === "Or") {
        i++
        items.push(and())
      }
      return groupOf("or", items)
    }

    if (tokens.length === 0) return { _tag: "Ok", filter: EMPTY_FILTER }
    const node = or()
    const rest = peek()
    if (rest !== undefined) {
      return fail(FiltersMessages.text("error.unexpected", { word: wordOf(rest) }), rest.at)
    }
    return { _tag: "Ok", filter: asGroup(node) }
  } catch (error) {
    if (error instanceof Failure) return { _tag: "Error", error: error.error }
    throw error
  }
}

// ——— Tree → text ———

const needsQuotes = (value: string) =>
  value === "" || /[\s()"\\]/.test(value) || Object.hasOwn(KEYWORDS, value.toLowerCase())

const quoted = (value: string) =>
  needsQuotes(value) ? `"${value.replace(/["\\]/g, (char) => `\\${char}`)}"` : value

const SIGN: Readonly<Record<CompareOp, string>> = { is: ":", gt: ">", lt: "<" }

const printNode = (grammar: FilterGrammar, node: FilterNode, top: boolean): string => {
  if (node._tag === "Condition") {
    const body =
      fieldOf(grammar, node.field)?.type === "flag"
        ? node.field
        : `${node.field}${SIGN[node.op]}${quoted(node.value)}`
    return node.not ? `NOT ${body}` : body
  }
  const inner = node.items
    .map((item) => printNode(grammar, item, false))
    .join(node.op === "and" ? " AND " : " OR ")
  if (node.items.length === 0) return node.not ? "NOT ()" : top ? "" : "()"
  if (node.not) return `NOT (${inner})`
  return top || node.items.length === 1 ? inner : `(${inner})`
}

/** The text of a filter, as the editor's text field shows it and as it is stored. */
export const printFilter = (grammar: FilterGrammar, filter: FilterNode): string =>
  printNode(grammar, filter, true)

/**
 * The filter as the editor builds it: a condition with no value yet is left out, a group left
 * empty too, so that what is half written never narrows nor fails.
 */
export const completeFilter = (grammar: FilterGrammar, filter: FilterGroup): FilterGroup => {
  const keep = (node: FilterNode): ReadonlyArray<FilterNode> => {
    if (node._tag === "Condition") {
      return fieldOf(grammar, node.field)?.type === "flag" || node.value.trim() !== "" ? [node] : []
    }
    const items = node.items.flatMap(keep)
    return items.length === 0 ? [] : [{ ...node, items }]
  }
  return { ...filter, items: filter.items.flatMap(keep) }
}

// ——— Matching ———

/**
 * What a condition reads of a thing, by field name: a text, a list of texts (labels, reviewers,
 * stages), a flag, a number; `null` when the thing does not say (it then meets no condition on
 * it but a negated one).
 */
export type SubjectValue = string | number | boolean | null | ReadonlyArray<string>

export type FilterSubject = Readonly<Record<string, SubjectValue>>

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

const globMatches = (pattern: string, value: string): boolean => {
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*")
  return new RegExp(`^${source}$`, "i").test(value)
}

/** The username `me` stands for; `me` matches nobody while the person is not known. */
const personOf = (value: string, me: string | null): string | null =>
  same(value, "me") || same(value, "@me") ? me : value.replace(/^@/, "")

/** The texts of a value: one, several, none. */
const textsOf = (value: SubjectValue | undefined): ReadonlyArray<string> =>
  typeof value === "string" ? [value] : Array.isArray(value) ? value : []

const conditionHolds = (
  field: FilterField,
  node: FilterCondition,
  value: SubjectValue | undefined,
  me: string | null,
): boolean => {
  const wanted = node.value
  switch (field.type) {
    case "path":
      return textsOf(value).some(
        (one) =>
          same(one, wanted) ||
          one.toLowerCase().startsWith(`${wanted.toLowerCase().replace(/\/+$/, "")}/`),
      )
    case "person": {
      const who = personOf(wanted, me)
      return who !== null && textsOf(value).some((one) => same(one, who))
    }
    case "label":
    case "choice":
      return textsOf(value).some((one) => same(one, wanted))
    case "flag":
      return value === true
    case "contains":
      return textsOf(value).some((one) => fold(one).includes(fold(wanted)))
    case "glob":
      return textsOf(value).some((one) => globMatches(wanted, one))
    case "number": {
      if (typeof value !== "number") return false
      const number = Number(wanted)
      return node.op === "gt"
        ? value > number
        : node.op === "lt"
          ? value < number
          : value === number
    }
  }
}

/**
 * Whether a thing passes `filter`; `subject` is what its fields read, `me` the person's username
 * for `me`. A condition on a field the grammar does not know holds for none.
 */
export const filterMatches = (
  grammar: FilterGrammar,
  filter: FilterNode,
  subject: FilterSubject,
  me: string | null,
): boolean => {
  const holds = (() => {
    if (filter._tag === "Group") {
      return filter.op === "and"
        ? filter.items.every((item) => filterMatches(grammar, item, subject, me))
        : filter.items.some((item) => filterMatches(grammar, item, subject, me))
    }
    const field = fieldOf(grammar, filter.field)
    return field !== undefined && conditionHolds(field, filter, subject[filter.field], me)
  })()
  return filter.not ? !holds : holds
}
