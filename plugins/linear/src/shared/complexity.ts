/**
 * The points a GraphQL query costs Linear, by Linear's rule: 0.1 per property, 1 per object, and a
 * connection multiplies what each of its items costs by its page size (`first`, 50 when not said).
 * Computed from the query's text and its variables, not measured: the plugin keeps its queries
 * under `QUERY_BUDGET`, and the fake Linear refuses one above `QUERY_POINTS_AT_MOST`, as Linear does.
 * Pure, and with no GraphQL library: the queries are the plugin's own.
 */

/** What Linear refuses a query above. */
export const QUERY_POINTS_AT_MOST = 10_000

/** What the plugin's queries stay under, with room left. */
export const QUERY_BUDGET = 8_000

/** The page size Linear gives a connection that names none. */
const DEFAULT_PAGE = 50

type Token = { readonly kind: "name" | "punct" | "value"; readonly text: string }

const tokensOf = (query: string): ReadonlyArray<Token> => {
  const tokens: Array<Token> = []
  const pattern =
    /\s+|,|#[^\n]*|("(?:[^"\\]|\\.)*")|(\.\.\.)|([{}()[\]:!$=@])|(-?\d+(?:\.\d+)?)|([_A-Za-z][_0-9A-Za-z]*)/gy
  let at = 0
  while (at < query.length) {
    pattern.lastIndex = at
    const match = pattern.exec(query)
    if (match === null) throw new Error(`Unexpected character at ${at} of the query.`)
    at = pattern.lastIndex
    if (match[1] !== undefined || match[4] !== undefined) {
      tokens.push({ kind: "value", text: match[0] })
    } else if (match[2] !== undefined || match[3] !== undefined) {
      tokens.push({ kind: "punct", text: match[0] })
    } else if (match[5] !== undefined) {
      tokens.push({ kind: "name", text: match[0] })
    }
  }
  return tokens
}

interface Field {
  readonly name: string
  /** The page size it asks for, when it says one. */
  readonly first: number | null
  readonly children: ReadonlyArray<Field> | null
}

const parse = (tokens: ReadonlyArray<Token>, variables: Readonly<Record<string, unknown>>) => {
  let at = 0
  const peek = () => tokens[at]
  const next = () => {
    const token = tokens[at++]
    if (token === undefined) throw new Error("The query ends too early.")
    return token
  }
  const expect = (text: string) => {
    const token = next()
    if (token.text !== text) throw new Error(`Expected ${text}, found ${token.text}.`)
  }

  /** Skips a value (a literal, a variable, an object, a list); gives a number it reads. */
  const value = (): number | null => {
    const token = next()
    if (token.text === "$") {
      const named = variables[next().text]
      return typeof named === "number" ? named : null
    }
    if (token.text === "{" || token.text === "[") {
      const close = token.text === "{" ? "}" : "]"
      while (peek()?.text !== close) {
        if (token.text === "{") {
          next()
          expect(":")
        }
        value()
      }
      next()
      return null
    }
    return token.kind === "value" && /^-?\d/.test(token.text) ? Number(token.text) : null
  }

  const args = (): number | null => {
    let first: number | null = null
    expect("(")
    while (peek()?.text !== ")") {
      const name = next().text
      expect(":")
      const read = value()
      if (name === "first" || name === "last") first = read
    }
    next()
    return first
  }

  const selection = (): ReadonlyArray<Field> => {
    const fields: Array<Field> = []
    expect("{")
    while (peek()?.text !== "}") {
      if (peek()?.text === "...") {
        next()
        // An inline fragment counts as what it selects; a named one is not the plugin's way.
        if (peek()?.text === "on") {
          next()
          next()
        }
        fields.push(...selection())
        continue
      }
      let name = next().text
      if (peek()?.text === ":") {
        next()
        name = next().text
      }
      const first = peek()?.text === "(" ? args() : null
      const children = peek()?.text === "{" ? selection() : null
      fields.push({ name, first, children })
    }
    next()
    return fields
  }

  // The operation's head (`query Name($first: Int)`), then its selection.
  while (peek() !== undefined && peek()?.text !== "{") {
    if (peek()?.text === "(") {
      let depth = 0
      do {
        const token = next().text
        depth += token === "(" ? 1 : token === ")" ? -1 : 0
      } while (depth > 0)
    } else next()
  }
  return selection()
}

const isPage = (field: Field) => field.name === "nodes" || field.name === "edges"

const costOf = (field: Field): number => {
  if (field.children === null) return 0.1
  const connection = field.children.some(isPage)
  if (!connection) return 1 + sum(field.children)
  const size = field.first ?? DEFAULT_PAGE
  return field.children.reduce(
    (total, child) => total + (isPage(child) ? size : 1) * costOf(child),
    0,
  )
}

const sum = (fields: ReadonlyArray<Field>) => fields.reduce((total, one) => total + costOf(one), 0)

/** The points `query` costs with `variables`, rounded up. */
export const complexityOf = (
  query: string,
  variables: Readonly<Record<string, unknown>> = {},
): number => Math.ceil(Math.round(sum(parse(tokensOf(query), variables)) * 10) / 10)
