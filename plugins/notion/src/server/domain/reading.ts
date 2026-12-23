import { fenceUntrusted } from "@daive/sdk/contracts"
import {
  type DatabaseInfo,
  type NotionPage,
  type PageComment,
  type PageText,
  wordsOf,
} from "../../shared/index.ts"
import { textOfValue } from "./properties.ts"

/**
 * What Claude reads of Notion, as text. Pure. Whatever Notion holds was written by others, a name
 * of property included: all of it is fenced, the text of a page exactly as Notion writes it, since
 * a replacement must quote it.
 */

/** The most characters of a text given at once; past it, its headings and `from`. */
export const CUT_AT = 50_000

/** The most characters of comments given, the latest kept. */
export const COMMENTS_AT_MOST = 20_000

/** The most headings given of a long text. */
const HEADINGS_AT_MOST = 200

/** `at`, moved back when it would cut a character in two. */
const wholeAt = (text: string, at: number): number => {
  const before = text.charCodeAt(at - 1)
  const after = text.charCodeAt(at)
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff ? at - 1 : at
}

export interface Piece {
  readonly start: number
  readonly end: number
  readonly text: string
  /** Where the rest starts; `null` at the end. */
  readonly next: number | null
}

/**
 * The piece of `text` that starts at `from`, `CUT_AT` characters at most, cut at the end of a line
 * when one is near; `null` when the text ends before it.
 */
export const pieceOf = (text: string, from: number): Piece | null => {
  const asked = Number.isFinite(from) ? Math.max(0, Math.trunc(from)) : 0
  if (asked > 0 && asked >= text.length) return null
  const start = wholeAt(text, asked)
  if (text.length - start <= CUT_AT) {
    return { start, end: text.length, text: text.slice(start), next: null }
  }
  const line = text.lastIndexOf("\n", start + CUT_AT - 1) + 1
  const end = line > start + CUT_AT / 2 ? line : wholeAt(text, start + CUT_AT)
  return { start, end, text: text.slice(start, end), next: end }
}

export interface Heading {
  /** Where it starts: a `from`. */
  readonly from: number
  /** Its whole line. */
  readonly heading: string
}

/** The headings of a text, those of a block of code left out. */
export const headingsOf = (text: string): ReadonlyArray<Heading> => {
  const found: Array<Heading> = []
  let fence = ""
  let from = 0
  for (const line of text.split("\n")) {
    const marks = /^\s*(`{3,})/.exec(line)?.[1] ?? ""
    if (fence !== "") {
      if (marks.length >= fence.length && line.trim() === marks) fence = ""
    } else if (marks !== "") fence = marks
    else if (/^\s*#{1,6}\s/.test(line)) found.push({ from, heading: line.trim() })
    from += line.length + 1
  }
  return found.slice(0, HEADINGS_AT_MOST)
}

/** The latest comments that fit, oldest first. */
const lastOf = (comments: ReadonlyArray<PageComment>): ReadonlyArray<PageComment> => {
  let room = COMMENTS_AT_MOST
  const kept: Array<PageComment> = []
  for (const comment of comments.toReversed()) {
    room -= comment.text.length
    if (room < 0 && kept.length > 0) break
    kept.push(comment)
  }
  return kept.reverse()
}

/** The comments of a page as the field `comments` gives them. */
export const commentsTextOf = (comments: ReadonlyArray<PageComment>): string =>
  lastOf(comments)
    .map(({ author, at, text }) => `**${author === "" ? "Someone" : author}**, ${at}:\n\n${text}`)
    .join("\n\n---\n\n")

/** What a page says besides its text, in words; what is empty is left out. */
export const aboutOf = (
  page: NotionPage,
  database: DatabaseInfo | null,
): Readonly<Record<string, unknown>> => {
  const properties = Object.entries(page.properties).flatMap(([id, value]) => {
    const words = textOfValue(value)
    const name = database?.properties.find((one) => one.id === id)?.name ?? id
    return words === "" ? [] : [[name, words] as const]
  })
  return {
    page: page.id,
    ...(page.key === null ? {} : { key: page.key }),
    title: page.title,
    ...(database === null ? {} : { database: database.title }),
    ...(properties.length === 0 ? {} : { properties: Object.fromEntries(properties) }),
    url: page.url,
    edited: page.editedAt,
  }
}

/** Something of Notion's as JSON a model reads as data. */
export const fencedOf = (value: unknown): string =>
  fenceUntrusted(JSON.stringify(value, null, 2), "team")

/** A page read for Claude, its text a piece at a time. */
export interface Reading {
  readonly page: NotionPage
  readonly database: DatabaseInfo | null
  readonly text: PageText
  readonly piece: Piece
  /** The person said yes to this one read; the page is not shown. */
  readonly once: boolean
  /** Notion could not be reached: this is what the copy held. */
  readonly fromCopy: boolean
}

/** What `read_page` answers. */
export const readingText = (reading: Reading): string => {
  const { page, database, text, piece, once, fromCopy } = reading
  const comments = piece.start === 0 ? lastOf(text.comments) : []
  const left = text.comments.length - comments.length
  const length = text.markdown.length
  return [
    once
      ? "The person let you read this page once. Reading it again asks them again, and you may not write to it."
      : null,
    fromCopy
      ? `Notion cannot be reached: this is the page as it was read at ${new Date(text.readAt).toISOString()}.`
      : null,
    fencedOf(aboutOf(page, database)),
    text.truncated ? "Notion cut the text of this page: it is too long." : null,
    text.notShown > 0
      ? `${text.notShown} of its blocks cannot be said in Markdown: only Notion shows them.`
      : null,
    length === 0
      ? "It has no text."
      : piece.start === 0 && piece.next === null
        ? "Its text, exactly as Notion writes it."
        : `Its text, exactly as Notion writes it: characters ${piece.start} to ${piece.end} of ${length}.${
            piece.next === null ? "" : ` Read on with from: ${piece.next}.`
          }`,
    length === 0 ? null : fenceUntrusted(piece.text, "team"),
    piece.start === 0 && piece.next !== null
      ? `Its headings, each with the \`from\` that reads it.\n${fencedOf(headingsOf(text.markdown))}`
      : null,
    comments.length === 0
      ? null
      : `Its open comments${left > 0 ? `, the last ${comments.length} of ${text.comments.length}` : ""}.\n${fencedOf(
          comments.map(({ discussion, author, at, text: said }) => ({
            discussion,
            author: author === "" ? "Someone" : author,
            at,
            text: said,
          })),
        )}`,
  ]
    .filter((part) => part !== null)
    .join("\n\n")
}

/** Whether every one of `words` is in the title, the key or a property of `page`, capitals aside. */
export const holdsWords = (page: NotionPage, words: string): boolean => {
  const said = [page.title, page.key ?? "", ...Object.values(page.properties).flatMap(wordsOf)]
    .join("\n")
    .toLowerCase()
  return words
    .toLowerCase()
    .split(/\s+/)
    .every((word) => said.includes(word))
}
