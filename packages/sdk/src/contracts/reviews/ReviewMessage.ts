import type { Annotation, NotePlacement } from "./Annotation.ts"

/**
 * The one message a review sends to Claude, and its first line read back. The header holds numbers
 * and an id alone: nothing I write goes in it, so a header typed by hand draws a card at worst. The
 * transcript keeps the message, so its card is drawn anywhere (the page, a tile, after a restart)
 * from the text alone, as `ranCommandOf` reads a command I ran. English: Claude reads it.
 */

/** What the first line of a review says. */
export interface ReviewHeader {
  readonly id: string
  readonly round: number
  readonly notes: number
  readonly files: number
}

/** How many lines of a note's quote the message holds; the rest is counted. */
export const MESSAGE_QUOTE_LINES = 12

const HEADER =
  /^<review id="(rv_[0-9a-z]{10})" round="(\d{1,6})" notes="(\d{1,4})" files="(\d{1,4})">$/

const CLOSE = "</review>"

/** The header `text` starts with (its first line, whole), `null` when it starts with none. Pure. */
export const reviewHeaderOf = (text: string): ReviewHeader | null => {
  const end = text.indexOf("\n")
  const match = HEADER.exec((end === -1 ? text : text.slice(0, end)).trimEnd())
  if (match === null) return null
  return {
    id: match[1] ?? "",
    round: Number(match[2]),
    notes: Number(match[3]),
    files: Number(match[4]),
  }
}

/** The first line of a review. */
export const reviewHeaderLine = (header: ReviewHeader): string =>
  `<review id="${header.id}" round="${header.round}" notes="${header.notes}" files="${header.files}">`

/** A note of the message: its number, what I wrote, and where its lines are now (`null`: unknown). */
export interface MessageNote {
  readonly n: number
  readonly note: Pick<Annotation, "anchor" | "body" | "suggestion" | "follows">
  readonly place: NotePlacement | null
}

/** A note before it has a number. */
export type UnnumberedNote = Omit<MessageNote, "n">

/** The line of a note now: where its lines are, or where they were. */
const lineOf = (note: UnnumberedNote): number => {
  const { anchor } = note.note
  if (anchor._tag !== "Lines") return 0
  if (anchor.side === "new" && (note.place?._tag === "Here" || note.place?._tag === "Changed")) {
    return note.place.start
  }
  return anchor.start
}

/**
 * The notes in the order of the message, numbered from 1: by the order of `files` (the list the
 * page shows), then by line; a note on a whole file before the lines of its file. A file not in the
 * list comes after, by its path. Pure.
 */
export const numberNotes = <N extends UnnumberedNote>(
  notes: ReadonlyArray<N>,
  files: ReadonlyArray<string>,
): ReadonlyArray<N & { readonly n: number }> => {
  const rank = new Map(files.map((path, index) => [path, index]))
  const pathOf = (note: UnnumberedNote) =>
    note.note.anchor._tag === "Block" ? "" : note.note.anchor.path
  return notes
    .map((note, index) => ({ note, index }))
    .toSorted((a, b) => {
      const pathA = pathOf(a.note)
      const pathB = pathOf(b.note)
      const rankA = rank.get(pathA) ?? Number.MAX_SAFE_INTEGER
      const rankB = rank.get(pathB) ?? Number.MAX_SAFE_INTEGER
      if (rankA !== rankB) return rankA - rankB
      if (pathA !== pathB) return pathA < pathB ? -1 : 1
      const wholeA = a.note.note.anchor._tag === "File" ? 0 : 1
      const wholeB = b.note.note.anchor._tag === "File" ? 0 : 1
      if (wholeA !== wholeB) return wholeA - wholeB
      return lineOf(a.note) - lineOf(b.note) || a.index - b.index
    })
    .map(({ note }, index) => ({ ...note, n: index + 1 }))
}

const LANGUAGES: Readonly<Record<string, string>> = {
  ts: "ts",
  tsx: "tsx",
  mts: "ts",
  cts: "ts",
  js: "js",
  jsx: "jsx",
  mjs: "js",
  cjs: "js",
  json: "json",
  md: "md",
  mdx: "mdx",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  cs: "csharp",
  php: "php",
  sh: "sh",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  css: "css",
  scss: "scss",
  html: "html",
  sql: "sql",
  vue: "vue",
  svelte: "svelte",
}

/** The language of a fence, by the file's extension; "" when unknown. */
const languageOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot <= 0 ? "" : (LANGUAGES[name.slice(dot + 1).toLowerCase()] ?? "")
}

/** A fence longer than the longest run of backticks in `text`, three at least. */
const fenceOf = (text: string): string => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((run) => run[0].length))
  return "`".repeat(Math.max(3, longest + 1))
}

/** `lines` in a fence of `path`'s language, cut to 12 lines, the rest counted after it. */
const fenced = (path: string, lines: ReadonlyArray<string>): string => {
  const shown = lines.slice(0, MESSAGE_QUOTE_LINES)
  const fence = fenceOf(shown.join("\n"))
  const rest = lines.length - shown.length
  return [
    `${fence}${languageOf(path)}`,
    ...shown,
    fence,
    ...(rest > 0 ? [`… ${rest} more ${rest === 1 ? "line" : "lines"}`] : []),
  ].join("\n")
}

/** Where a note's lines are, as its first line says it: `:11`, `:11-14`, `:10 (removed)`. */
const whereOf = (note: MessageNote): string => {
  const { anchor } = note.note
  if (anchor._tag !== "Lines") return ""
  const span = (start: number, end: number) => (end > start ? `:${start}-${end}` : `:${start}`)
  if (anchor.side === "old") return `${span(anchor.start, anchor.end)} (removed)`
  const place = note.place
  if (place?._tag === "Here" || place?._tag === "Changed") {
    const moved = place._tag === "Changed" ? " (these lines changed since I wrote this)" : ""
    return `${span(place.start, place.end)}${moved}`
  }
  const gone = place?._tag === "Gone" ? " (these lines are gone)" : ""
  return `${span(anchor.start, anchor.end)}${gone}`
}

/** One note as Claude reads it. */
const noteText = (note: MessageNote): string => {
  const { anchor, body, suggestion, follows } = note.note
  const said = `${follows === undefined ? "" : `Again (round ${follows.round}, #${follows.n}): `}${body.trim()}`
  if (anchor._tag === "Block") {
    return [`#${note.n} (plan)`, fenced("", anchor.quote.split("\n")), said].join("\n")
  }
  if (anchor._tag === "File") return [`#${note.n} ${anchor.path}`, said].join("\n")
  const suggested = anchor.side === "new" && suggestion !== null
  const head = `#${note.n} ${anchor.path}${whereOf(note)}${suggested ? " — suggested change" : ""}`
  const replace = !suggested
    ? []
    : suggestion === ""
      ? ["Delete these lines."]
      : ["Replace with:", fenced(anchor.path, suggestion.split("\n"))]
  return [head, fenced(anchor.path, anchor.quote), ...replace, ...(said === "" ? [] : [said])].join(
    "\n",
  )
}

/** What Claude is asked, by what the review is about. */
const ASKED: Readonly<Record<"changes" | "plan", ReadonlyArray<string>>> = {
  changes: [
    "I reviewed your changes. Address each note. End your answer with one line per note:",
    "`#<n>: done`, `#<n>: not done — <why>` or `#<n>: question — <question>`.",
  ],
  plan: [
    "I reviewed your plan and keep you planning. Address each note in the plan you propose next.",
  ],
}

/**
 * The message of a review: its header, what Claude is asked to answer, each note (already
 * numbered, `numberNotes`) with the path, the line of today and the lines I saw, then my overall
 * note, then `</review>`. A review of a plan (`kind: "plan"`, the reason of its `Deny`) quotes the
 * blocks I wrote on, and asks for a plan again. Pure.
 */
export const reviewMessageOf = (review: {
  readonly id: string
  readonly round: number
  readonly summary: string
  readonly notes: ReadonlyArray<MessageNote>
  readonly kind?: "changes" | "plan"
}): string => {
  const paths = new Set(
    review.notes.flatMap((note) =>
      note.note.anchor._tag === "Block" ? [] : [note.note.anchor.path],
    ),
  )
  const header = reviewHeaderLine({
    id: review.id,
    round: review.round,
    notes: review.notes.length,
    files: paths.size,
  })
  const summary = review.summary.trim()
  return [
    [header, ...ASKED[review.kind ?? "changes"]].join("\n"),
    ...review.notes.map(noteText),
    ...(summary === "" ? [] : [`Overall: ${summary}`]),
  ]
    .join("\n\n")
    .concat(`\n${CLOSE}`)
}
