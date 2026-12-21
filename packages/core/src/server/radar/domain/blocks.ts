import { type BlockPlace, type BlockText, RADAR_LIMITS } from "@daive/sdk/contracts"

/**
 * The blocks of a file git merged with conflicts (`diff3`), and where each sits in both sides'
 * files. Pure.
 *
 * A marker is ours only when it carries the id of our trees (`<<<<<<< <tree a>`, `>>>>>>> <tree
 * b>`): a file that already holds markers does not fool the radar. A line may end with `\r`.
 */

/** One block: its three parts, as lines; `base` `null` when git gave no base section. */
export interface RawBlock {
  readonly a: ReadonlyArray<string>
  readonly base: ReadonlyArray<string> | null
  readonly b: ReadonlyArray<string>
}

/** A block placed and bounded. */
export interface PlacedBlock {
  readonly a: BlockPlace
  readonly b: BlockPlace
  readonly bothAdded: boolean
  readonly text: {
    readonly a: BlockText
    readonly b: BlockText
    readonly base: BlockText | null
  }
}

const plain = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line)

/** The lines of a text, its last newline not making one more. */
export const linesOf = (text: string): ReadonlyArray<string> => {
  if (text === "") return []
  const lines = text.split("\n")
  if (lines[lines.length - 1] === "") lines.pop()
  return lines
}

/** The blocks of `merged` that carry our markers, in order. */
export const rawBlocksOf = (
  merged: string,
  treeA: string,
  treeB: string,
): ReadonlyArray<RawBlock> => {
  const open = `<<<<<<< ${treeA}`
  const close = `>>>>>>> ${treeB}`
  const blocks: Array<RawBlock> = []
  type Part = "a" | "base" | "b"
  let part: Part | null = null
  let a: Array<string> = []
  let base: Array<string> | null = null
  let b: Array<string> = []
  for (const raw of linesOf(merged)) {
    const line = plain(raw)
    if (part === null) {
      if (line === open) {
        part = "a"
        a = []
        base = null
        b = []
      }
      continue
    }
    if (line === open) {
      // A block opened again before it closed: what came before is no block.
      a = []
      base = null
      b = []
      part = "a"
    } else if (part === "a" && (line === "|||||||" || line.startsWith("||||||| "))) {
      part = "base"
      base = []
    } else if ((part === "a" || part === "base") && line === "=======") {
      part = "b"
    } else if (part === "b" && line === close) {
      blocks.push({ a, base, b })
      part = null
    } else if (part === "a") a.push(raw)
    else if (part === "base") base?.push(raw)
    else b.push(raw)
  }
  return blocks
}

/** `lines` as a text of at most `RADAR_LIMITS.blockLines` lines and `blockBytes` bytes. */
export const boundedText = (lines: ReadonlyArray<string>): BlockText => {
  const encoder = new TextEncoder()
  let size = 0
  const kept: Array<string> = []
  for (const line of lines.slice(0, RADAR_LIMITS.blockLines)) {
    const bytes = encoder.encode(`${line}\n`).length
    if (size + bytes > RADAR_LIMITS.blockBytes) {
      return { text: kept.join("\n"), cut: true }
    }
    size += bytes
    kept.push(line)
  }
  return { text: kept.join("\n"), cut: lines.length > RADAR_LIMITS.blockLines }
}

/**
 * Where `lines` start in `file`, looked for from `from` (0-based) on; `null` when they are not
 * there or are none.
 */
export const placeIn = (
  file: ReadonlyArray<string>,
  lines: ReadonlyArray<string>,
  from: number,
): number | null => {
  if (lines.length === 0) return null
  const wanted = lines.map(plain)
  for (let at = Math.max(0, from); at + wanted.length <= file.length; at++) {
    let found = true
    for (let index = 0; index < wanted.length; index++) {
      if (plain(file[at + index] ?? "") !== wanted[index]) {
        found = false
        break
      }
    }
    if (found) return at
  }
  return null
}

/**
 * The blocks of `merged`, at most `RADAR_LIMITS.blocksPerFile` (the rest counted in
 * `moreBlocks`), each placed in the files of both sides (`null` when a side has no such file).
 * `withBase`: the base has the file (a stage 1), so a block whose base section is empty was only
 * added to on both sides (`bothAdded`); a file created on both sides never is.
 */
export const blocksOf = (input: {
  readonly merged: string
  readonly treeA: string
  readonly treeB: string
  readonly fileA: string | null
  readonly fileB: string | null
  readonly withBase: boolean
}): { readonly blocks: ReadonlyArray<PlacedBlock>; readonly moreBlocks: number } => {
  const raw = rawBlocksOf(input.merged, input.treeA, input.treeB)
  const linesA = input.fileA === null ? [] : linesOf(input.fileA)
  const linesB = input.fileB === null ? [] : linesOf(input.fileB)
  let fromA = 0
  let fromB = 0
  const blocks: Array<PlacedBlock> = []
  for (const block of raw.slice(0, RADAR_LIMITS.blocksPerFile)) {
    const atA = placeIn(linesA, block.a, fromA)
    const atB = placeIn(linesB, block.b, fromB)
    if (atA !== null) fromA = atA + block.a.length
    if (atB !== null) fromB = atB + block.b.length
    blocks.push({
      a: { line: atA === null ? null : atA + 1, lines: block.a.length },
      b: { line: atB === null ? null : atB + 1, lines: block.b.length },
      bothAdded: input.withBase && block.base !== null && block.base.length === 0,
      text: {
        a: boundedText(block.a),
        b: boundedText(block.b),
        base: block.base === null ? null : boundedText(block.base),
      },
    })
  }
  return { blocks, moreBlocks: Math.max(0, raw.length - RADAR_LIMITS.blocksPerFile) }
}
