/**
 * JSON as VS Code reads its own files (`settings.json`, `keybindings.json`): with comments (line
 * comments and block comments) and a comma before a closing bracket. Pure.
 *
 * The proof of concept skipped such a file in silence, which is most of them: a person's settings
 * hold a comment as soon as they have kept them for a while.
 */

/** The index of the first character after `from` that is neither a blank nor a comment. */
const significantAfter = (text: string, from: number): number => {
  let i = from
  while (i < text.length) {
    const char = text[i]
    if (char === " " || char === "\t" || char === "\n" || char === "\r") i += 1
    else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n" && text[i] !== "\r") i += 1
    } else if (char === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2)
      i = end === -1 ? text.length : end + 2
    } else return i
  }
  return i
}

/**
 * `text` as plain JSON: its comments gone (a string that holds `//` is not one), a trailing comma
 * dropped, a byte-order mark too. The text stays as broken as it was otherwise.
 */
export const stripJsonc = (text: string): string => {
  const source = text.startsWith("\uFEFF") ? text.slice(1) : text
  let out = ""
  let i = 0
  while (i < source.length) {
    const char = source[i] ?? ""
    if (char === '"') {
      let end = i + 1
      while (end < source.length && source[end] !== '"') end += source[end] === "\\" ? 2 : 1
      out += source.slice(i, end + 1)
      i = end + 1
    } else if (char === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n" && source[i] !== "\r") i += 1
    } else if (char === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2)
      i = end === -1 ? source.length : end + 2
      // A comment between two words still separates them.
      out += " "
    } else if (char === ",") {
      const next = source[significantAfter(source, i + 1)]
      if (next !== "}" && next !== "]") out += char
      i += 1
    } else {
      out += char
      i += 1
    }
  }
  return out
}

/** The value `text` holds, `undefined` when it is not JSON even once its comments are gone. */
export const parseJsonc = (text: string): unknown => {
  try {
    return JSON.parse(stripJsonc(text))
  } catch {
    return undefined
  }
}
