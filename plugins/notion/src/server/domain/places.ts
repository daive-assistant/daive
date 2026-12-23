import type { PageComment, PropertyValue } from "../../shared/index.ts"
import { driftOf } from "./drift.ts"

/**
 * Where a write goes in a page, whether it is there already, and the line that says what a page is
 * about. Pure.
 */

/** How many times `part` is in `text`. */
export const timesIn = (text: string, part: string): number =>
  part === "" ? 0 : text.split(part).length - 1

/** A heading of a page: its line, as Notion must be told it; or why none is named for sure. */
export type HeadingFound =
  | { readonly _tag: "Found"; readonly line: string }
  | { readonly _tag: "Missing" }
  | { readonly _tag: "Twice" }

/** A heading without its marks: neither its `#` nor what Notion says of its color after it. */
const titleOf = (heading: string): string =>
  heading
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/\s*\{[^{}]*\}$/, "")
    .trim()

/** The lines of `markdown` that are headings, those of a block of code left out. */
const headingsOf = (markdown: string): ReadonlyArray<string> => {
  const headings: Array<string> = []
  let fence = ""
  for (const written of markdown.split(/\r?\n/)) {
    const line = written.trim()
    const marks = /^`{3,}/.exec(line)?.[0] ?? ""
    if (fence !== "") {
      if (marks.length >= fence.length && line === marks) fence = ""
    } else if (marks !== "" && !line.slice(marks.length).includes("`")) fence = marks
    else if (/^#{1,6}\s+\S/.test(line)) headings.push(line)
  }
  return headings
}

/**
 * The heading of `markdown` titled `wanted`, with or without its `#`: to the letter, else but for
 * its capitals. Its line must be in the text once, as part of another line included: Notion refuses
 * a place it finds twice.
 */
export const headingOf = (markdown: string, wanted: string): HeadingFound => {
  const title = titleOf(wanted)
  if (title === "") return { _tag: "Missing" }
  const all = headingsOf(markdown)
  const exact = all.filter((line) => titleOf(line) === title)
  const found =
    exact.length > 0
      ? exact
      : all.filter((line) => titleOf(line).toLowerCase() === title.toLowerCase())
  const [line] = found
  if (line === undefined) return { _tag: "Missing" }
  return found.length === 1 && timesIn(markdown, line) === 1
    ? { _tag: "Found", line }
    : { _tag: "Twice" }
}

const reads = (before: string, now: string): boolean =>
  driftOf({ title: "", status: null, text: before }, { title: "", status: null, text: now })
    .length === 0

/**
 * Whether a change of a text Notion did not answer for is in it, read again (`now`): the text is
 * what the change makes of `before` (`expected`), or what it adds is there once more. A change the
 * comparison does not see (a bullet moved in, another language of code) is there only by the
 * second: `now` may differ from `before` by the address of an image alone, signed anew.
 */
export const isTextThere = (input: {
  readonly before: string
  readonly expected: string
  readonly added: string
  readonly now: string
}): boolean => {
  const { before, expected, added, now } = input
  if (now === before) return false
  if (timesIn(now, added) > timesIn(before, added)) return true
  return !reads(before, expected) && reads(expected, now)
}

/** Whether a comment Notion did not answer for is among `now`: one of mine that was not there. */
export const isCommentThere = (input: {
  readonly before: ReadonlyArray<PageComment>
  readonly now: ReadonlyArray<PageComment>
  readonly me: string | null
  readonly discussion: string | null
}): boolean => {
  const { before, now, me, discussion } = input
  if (me === null) return false
  return now.some(
    (one) =>
      one.authorId === me &&
      !before.some((held) => held.id === one.id) &&
      (discussion === null
        ? !before.some((held) => held.discussion === one.discussion)
        : one.discussion === discussion),
  )
}

/** What tells a value from another: people and pages by their id, whatever their name is now. */
const meantBy = (value: PropertyValue | null): string => {
  const list = (items: ReadonlyArray<string>) => (items.length === 0 ? "" : JSON.stringify(items))
  if (value === null) return ""
  switch (value._tag) {
    case "Text":
    case "Other":
      return value.text
    case "Number":
      return value.number === null ? "" : String(value.number)
    case "Checkbox":
      return String(value.checked)
    case "Options":
      return list(value.options.toSorted())
    case "Status":
      return value.name ?? ""
    case "Date":
      return list([value.start, value.end].filter((one) => one !== null).map(instantOf))
    case "People":
      return list(value.people.map((one) => one.id).toSorted())
    case "Relation":
      return list(value.pages.toSorted())
  }
}

/** A date to compare: a time is the same however its zone is written, a day is itself. */
const instantOf = (date: string): string => {
  const at = date.includes("T") ? Date.parse(date) : Number.NaN
  return Number.isNaN(at) ? date : String(at)
}

/** Whether two values of one property say the same; one that Notion does not give is empty. */
export const isSameValue = (one: PropertyValue | null, other: PropertyValue | null): boolean =>
  meantBy(one) === meantBy(other)

/** `text`, which someone else may have written, as words of a Markdown text: nothing in it acts. */
export const wordsAsText = (text: string): string =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_[\]<>~$|]/g, "\\$&")

/** The line that says what a page is about: its label, to its address when it has one. */
export const aboutLine = (about: {
  readonly label: string
  readonly url: string | null
}): string => {
  const label = wordsAsText(about.label)
  if (about.url === null || !URL.canParse(about.url)) return `About ${label}`
  const url = new URL(about.url)
  if (url.protocol !== "https:" && url.protocol !== "http:") return `About ${label}`
  const address = url.href.replace(/[()<>\\]/g, (one) => `%${one.charCodeAt(0).toString(16)}`)
  return `About [${label}](${address})`
}
