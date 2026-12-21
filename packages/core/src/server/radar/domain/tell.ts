import {
  type BlockPlace,
  type ClashBlockText,
  type ClashFile,
  inertMentions,
  RADAR_LIMITS,
} from "@daive/sdk/contracts"
import { RADAR_MODEL_TEXTS as SAY } from "./modelTexts.ts"

/**
 * What Tell both sends to the lead session of each side of a collision. Pure.
 *
 * The side that gives way gets the blocks as a conflict, its own lines (`yours`), the base, and
 * the keeper's, fenced and announced as data, its `@agent-` made inert; the keeper gets its paths
 * and lines, without code. A block where both only added lines is not quoted. The keeper's code is
 * left out when its session read content from outside. Beyond `RADAR_LIMITS.tellChars`, the next
 * blocks give only their lines.
 */

/** One side of the collision, as the message names it. */
export interface TellSide {
  readonly title: string
  readonly branch: string | null
  readonly readOutside: boolean
}

export interface TellInput {
  readonly keeps: "a" | "b"
  readonly a: TellSide
  readonly b: TellSide
  readonly files: ReadonlyArray<ClashFile>
  readonly moreFiles: number
  /** The blocks' texts, as the last check read them. */
  readonly texts: ReadonlyArray<ClashBlockText>
}

/** The two messages: to the side that gives way, and to the one that keeps the lines. */
export interface TellMessages {
  readonly yields: string
  readonly keeps: string
}

/** The longest a title is, on its one line. */
const TITLE_CHARS = 80

/** A title on one line, at most 80 characters. */
export const oneLine = (title: string): string => {
  const flat = [...title.replace(/\s+/g, " ").trim()]
  return flat.length <= TITLE_CHARS ? flat.join("") : `${flat.slice(0, TITLE_CHARS - 1).join("")}…`
}

/** A title or a path, quoted as JSON: on one line, its quotes escaped. */
export const quoted = (text: string): string => JSON.stringify(text)

/** A fence longer than any run of backticks in `text`, and never shorter than three. */
export const fenceFor = (text: string): string => {
  let longest = 0
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length)
  return "`".repeat(Math.max(3, longest + 1))
}

/** The lines a block takes in a side's file, "44-45" or "44"; `null` when not found. */
export const linesText = (place: BlockPlace): string | null => {
  if (place.line === null) return null
  return place.lines <= 1 ? String(place.line) : `${place.line}-${place.line + place.lines - 1}`
}

/** A part of a block, its last line ended. */
const part = (text: string) => (text === "" ? "" : `${text}\n`)

/** A block as git would write it in the file of the side that gives way. */
const conflictOf = (yours: string, base: string | null, theirs: string, other: string) =>
  [
    `<<<<<<< ${SAY.yours}\n`,
    part(yours),
    base === null ? "" : `||||||| ${SAY.base}\n${part(base)}`,
    "=======\n",
    part(theirs),
    `>>>>>>> ${other}`,
  ].join("")

/** The two messages of Tell both for `input`. */
export const tellMessages = (input: TellInput): TellMessages => {
  const giver: "a" | "b" = input.keeps === "a" ? "b" : "a"
  const keeper = input[input.keeps]
  const keeperTitle = oneLine(keeper.title)
  const head = [
    SAY.yieldIntro(quoted(keeperTitle), keeper.branch === null ? null : oneLine(keeper.branch)),
    "",
    SAY.yieldAsk,
  ].join("\n")
  const yields: Array<string> = [head]
  const keeps: Array<string> = [SAY.keepIntro]
  let size = head.length

  for (const file of input.files) {
    const path = quoted(file.path)
    if (file.kind === "modifyDelete" || file.kind === "other") {
      const line = SAY[file.kind](path)
      yields.push(line)
      keeps.push(line)
      size += line.length + 2
      continue
    }
    if (file.kind === "addAdd") {
      yields.push(SAY.addAddYield(path))
      keeps.push(SAY.addAddKeep(path))
      size += SAY.addAddYield(path).length + 2
    }
    file.blocks.forEach((block, index) => {
      if (block.bothAdded) return
      const mine = linesText(block[giver])
      keeps.push(SAY.where(path, linesText(block[input.keeps])))
      const text = input.texts.find((one) => one.path === file.path && one.index === index)
      if (text === undefined) {
        yields.push(SAY.where(path, mine))
        return
      }
      // The keeper's lines were written by Claude elsewhere: an `@agent-` in them wakes nothing.
      // The giver's own lines and the base stay as they are, to be put back exactly.
      const theirs = keeper.readOutside ? SAY.notShown : inertMentions(text[input.keeps].text)
      const body = conflictOf(text[giver].text, text.base?.text ?? null, theirs, keeperTitle)
      const fence = fenceFor(body)
      const quote = `${SAY.where(path, mine)}\n${fence}\n${body}\n${fence}`
      if (size + quote.length + 2 > RADAR_LIMITS.tellChars) {
        const only = SAY.whereOnly(path, mine)
        yields.push(only)
        size += only.length + 2
        return
      }
      yields.push(quote)
      size += quote.length + 2
    })
    if (file.moreBlocks > 0) {
      yields.push(SAY.moreBlocks(file.moreBlocks))
      keeps.push(SAY.moreBlocks(file.moreBlocks))
    }
  }
  if (input.moreFiles > 0) {
    yields.push(SAY.moreFiles(input.moreFiles))
    keeps.push(SAY.moreFiles(input.moreFiles))
  }
  return { yields: yields.join("\n\n"), keeps: keeps.join("\n") }
}
