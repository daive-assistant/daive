/**
 * How a command written as a template (`$` of `daive:core`) becomes the words a process is started
 * with, and how a word is shown in the run's log. Pure; no shell is ever involved.
 */

/**
 * The words of a `$` template: its text is split on white space, quotes keep a word together and
 * a backslash keeps the next character as it is. The text is the template's as JavaScript reads
 * it: that backslash is written `\\` in the source, where `\ ` alone is already a plain space.
 * Each `${value}` is part of one word, never read as syntax. An array standing alone gives one
 * word per element; inside a word or quotes, its elements joined by spaces. `null` and
 * `undefined` are the empty text.
 */
export const wordsOf = (
  strings: ReadonlyArray<string>,
  values: ReadonlyArray<unknown>,
): ReadonlyArray<string> => {
  const words: Array<string> = []
  let current = ""
  let has = false
  let quote: string | null = null
  strings.forEach((text, index) => {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i] ?? ""
      if (quote !== null) {
        if (ch === quote) quote = null
        else current += ch
      } else if (ch === "'" || ch === '"') {
        quote = ch
        has = true
      } else if (ch === "\\" && i + 1 < text.length) {
        i++
        current += text[i] ?? ""
        has = true
      } else if (/\s/.test(ch)) {
        if (has) words.push(current)
        current = ""
        has = false
      } else {
        current += ch
        has = true
      }
    }
    if (index >= values.length) return
    const value = values[index]
    if (Array.isArray(value) && quote === null && !has) {
      // Alone: one word per element. What follows starts a word of its own.
      for (const one of value) words.push(String(one ?? ""))
    } else {
      current += Array.isArray(value)
        ? value.map((one) => String(one ?? "")).join(" ")
        : String(value ?? "")
      has = true
    }
  })
  if (quote !== null) throw new Error(`$: a ${quote} is not closed in the command.`)
  if (has) words.push(current)
  return words
}

/**
 * The texts of a template as JavaScript reads them; a text with an escape JavaScript does not know
 * (`\d`) has none there, so it is taken as written.
 */
export const textsOf = (strings: TemplateStringsArray): ReadonlyArray<string> =>
  Array.from(strings, (text: string | undefined, index) => text ?? strings.raw[index] ?? "")

/** A word as the log shows it: quoted when it is empty or holds a space, a quote or a sign. */
export const shown = (word: string): string =>
  word === "" || /[\s"'$`\\]/.test(word) ? `'${word.replaceAll("'", "'\\''")}'` : word
