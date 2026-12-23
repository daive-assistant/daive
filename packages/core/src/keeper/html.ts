/** A piece of a page, already safe: only `html` makes one. */
export class Html {
  readonly text: string
  constructor(text: string) {
    this.text = text
  }
}

type Part = Html | string | number | null | false | ReadonlyArray<Html>

const escaped = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")

const partOf = (part: Part): string => {
  if (part === null || part === false) return ""
  if (part instanceof Html) return part.text
  if (typeof part === "object") return part.map((one) => one.text).join("")
  return escaped(String(part))
}

/** Every value put in is escaped, but what `html` itself made. */
export const html = (strings: TemplateStringsArray, ...parts: ReadonlyArray<Part>): Html =>
  new Html(
    strings.reduce((text, string, index) => {
      const part = parts[index - 1]
      return `${text}${part === undefined ? "" : partOf(part)}${string}`
    }),
  )
