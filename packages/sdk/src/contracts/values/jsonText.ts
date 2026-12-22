// A JSON text written by hand, read with where each value is: what `JSON.parse` cannot say (its
// error's place differs by browser, and of a name written twice it silently keeps one).

import type { Value } from "./Value.ts"

export type JsonText =
  | {
      readonly _tag: "Json"
      readonly value: Value
      /** The line, from 1, of the value at a dotted path, or of the nearest one that holds it. */
      readonly lineOf: (at: string) => number
    }
  | { readonly _tag: "NotJson"; readonly line: number; readonly column: number }
  | { readonly _tag: "Twice"; readonly name: string; readonly line: number }

const SPACE = /[ \t\n\r]*/y
const SCALAR =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what JSON refuses
  /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y

class Stop {
  readonly at: number
  readonly twice: string | null
  constructor(at: number, twice: string | null = null) {
    this.at = at
    this.twice = twice
  }
}

/** Reads a JSON text: its value with the line of each part, or where it stops being JSON. */
export const readJsonText = (text: string): JsonText => {
  const places = new Map<string, number>()
  let at = 0
  const lineAt = (index: number): number => text.slice(0, index).split("\n").length
  const match = (pattern: RegExp): string | null => {
    pattern.lastIndex = at
    const found = pattern.exec(text)?.[0] ?? null
    if (found !== null) at += found.length
    return found
  }
  const take = (char: string): boolean => {
    match(SPACE)
    if (text[at] !== char) return false
    at++
    return true
  }
  const expect = (char: string): void => {
    if (!take(char)) throw new Stop(at)
  }
  const scalar = (): string => {
    match(SPACE)
    const found = match(SCALAR)
    if (found === null) throw new Stop(at)
    return found
  }
  const parts = (end: string, part: () => void): void => {
    if (take(end)) return
    do part()
    while (take(","))
    expect(end)
  }
  const value = (path: string): void => {
    match(SPACE)
    if (!places.has(path)) places.set(path, at)
    const under = (name: string | number) => (path === "" ? String(name) : `${path}.${name}`)
    if (take("[")) {
      let index = 0
      parts("]", () => value(under(index++)))
    } else if (take("{")) {
      const names = new Set<string>()
      parts("}", () => {
        match(SPACE)
        const start = at
        const key = scalar()
        if (!key.startsWith('"')) throw new Stop(start)
        const name = JSON.parse(key) as string
        if (names.has(name)) throw new Stop(start, name)
        names.add(name)
        places.set(under(name), start)
        expect(":")
        value(under(name))
      })
    } else scalar()
  }
  try {
    value("")
    match(SPACE)
    if (at < text.length) throw new Stop(at)
    const read = JSON.parse(text) as Value
    return {
      _tag: "Json",
      value: read,
      lineOf: (path) => {
        const names = path.split(".")
        for (let n = names.length; n > 0; n--) {
          const place = places.get(names.slice(0, n).join("."))
          if (place !== undefined) return lineAt(place)
        }
        return lineAt(places.get("") ?? 0)
      },
    }
  } catch (cause) {
    // Nested too deep for the stack: no schema is.
    const stop = cause instanceof Stop ? cause : new Stop(at)
    const line = lineAt(stop.at)
    return stop.twice === null
      ? { _tag: "NotJson", line, column: stop.at - text.lastIndexOf("\n", stop.at - 1) }
      : { _tag: "Twice", name: stop.twice, line }
  }
}
