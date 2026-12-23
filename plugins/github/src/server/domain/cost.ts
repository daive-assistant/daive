import type { GraphQLRequest } from "@daive/sdk/server"

/**
 * What a query costs of GitHub's hourly 5,000 points, by its documented formula, and how many nodes
 * it may give: each list (`first`, `last`) is asked once per node of the lists around it; a point is
 * a hundred of these requests, one at least. Pure.
 */

export interface Cost {
  readonly points: number
  readonly nodes: number
}

const TOKEN = /"(?:[^"\\]|\\.)*"|\.\.\.|[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[{}()[\]:$!,=@|&]/g

/** The index just after the bracket that closes the one at `from`. */
const closeOf = (tokens: ReadonlyArray<string>, from: number, open: string, close: string) => {
  let depth = 0
  for (let i = from; i < tokens.length; i++) {
    if (tokens[i] === open) depth += 1
    else if (tokens[i] === close && --depth === 0) return i + 1
  }
  return tokens.length
}

export const costOf = ({ query, variables = {} }: GraphQLRequest): Cost => {
  const tokens = query.match(TOKEN) ?? []
  const fragments = new Map<string, readonly [number, number]>()
  let root: readonly [number, number] = [0, 0]
  for (let i = 0; i < tokens.length; ) {
    const name = tokens[i] === "fragment" ? (tokens[i + 1] ?? "") : null
    // What an operation's variables hold is in parentheses, never in braces.
    while (i < tokens.length && tokens[i] !== "{") {
      i = tokens[i] === "(" ? closeOf(tokens, i, "(", ")") : i + 1
    }
    const end = closeOf(tokens, i, "{", "}")
    if (name === null) root = [i + 1, end - 1]
    else fragments.set(name, [i + 1, end - 1])
    i = end
  }

  let requests = 0
  let nodes = 0
  /** Reads a selection asked `times` times. */
  const read = ([from, to]: readonly [number, number], times: number): void => {
    for (let i = from; i < to; ) {
      if (tokens[i] === "...") {
        if (tokens[i + 1] === "on") {
          const end = closeOf(tokens, i + 3, "{", "}")
          read([i + 4, end - 1], times)
          i = end
        } else {
          const fragment = fragments.get(tokens[i + 1] ?? "")
          if (fragment !== undefined) read(fragment, times)
          i += 2
        }
        continue
      }
      i += tokens[i + 1] === ":" ? 3 : 1
      let size: number | null = null
      if (tokens[i] === "(") {
        const end = closeOf(tokens, i, "(", ")")
        for (let at = i; at < end; at++) {
          if ((tokens[at] === "first" || tokens[at] === "last") && tokens[at + 1] === ":") {
            const said = tokens[at + 2] === "$" ? variables[tokens[at + 3] ?? ""] : tokens[at + 2]
            size = Number(said)
          }
        }
        i = end
      }
      if (size !== null) {
        requests += times
        nodes += times * size
      }
      if (tokens[i] === "{") {
        const end = closeOf(tokens, i, "{", "}")
        read([i + 1, end - 1], times * (size ?? 1))
        i = end
      }
    }
  }
  read(root, 1)
  return { points: Math.max(1, Math.round(requests / 100)), nodes }
}
