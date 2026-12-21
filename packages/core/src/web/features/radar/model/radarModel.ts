import {
  type BlockPlace,
  type ClashBlockText,
  type ClashFile,
  type Collision,
  collisionsOf,
  isRealClash,
  type RadarState,
  type Text,
} from "@daive/sdk/contracts"

/**
 * What the radar's chips and card show of its state. Pure.
 */

/** How long a chip says "No longer clashes" once its last collision ended. */
export const CLEARED_SHOWN_MS = 60_000

/** One collision as a session's chip reads it: its side, and the other side's sessions. */
export interface ChipClash {
  readonly id: string
  readonly side: "a" | "b"
  /** The sessions of the other side, the lead first. */
  readonly others: ReadonlyArray<string>
  readonly told: boolean
}

/** A session's chip: the collisions it is on a side of (never `checkedAt`, which moves alone). */
export interface ChipView {
  readonly clashes: ReadonlyArray<ChipClash>
}

/** The chip of `session`; `null` when it clashes with nothing. */
export const chipOf = (state: RadarState, session: string): ChipView | null => {
  const clashes = collisionsOf(state, session).map(
    ({ collision, side }): ChipClash => ({
      id: collision.id,
      side,
      others: (side === "a" ? collision.b : collision.a).sessions,
      told: collision.told !== null,
    }),
  )
  return clashes.length === 0 ? null : { clashes }
}

/** Whether two chips show the same. */
export const sameChip = (a: ChipView | null, b: ChipView | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b)

/** The leads of the other sides, each once: who the session clashes with. */
export const othersOf = (chip: ChipView): ReadonlyArray<string> => [
  ...new Set(chip.clashes.flatMap((clash) => clash.others.slice(0, 1))),
]

/** Whether every collision of the chip was told. */
export const allTold = (chip: ChipView): boolean => chip.clashes.every((clash) => clash.told)

/** The sessions on a side of a collision now. */
export const clashingSessionsOf = (state: RadarState): ReadonlySet<string> =>
  new Set(
    state.collisions.flatMap((collision) => [...collision.a.sessions, ...collision.b.sessions]),
  )

/** Which sessions clash now, and when each one's last collision ended. */
export interface ClashMemory {
  readonly clashing: ReadonlySet<string>
  readonly ended: ReadonlyMap<string, number>
}

export const NO_MEMORY: ClashMemory = { clashing: new Set(), ended: new Map() }

/**
 * The memory after the state `state` at `now`: a session that clashed and no longer does ended
 * now; one that clashes again forgets its end; ends older than a minute are dropped.
 */
export const rememberedWith = (
  memory: ClashMemory,
  state: RadarState,
  now: number,
): ClashMemory => {
  const clashing = clashingSessionsOf(state)
  const ended = new Map(
    [...memory.ended].filter(
      ([session, at]) => !clashing.has(session) && now - at < CLEARED_SHOWN_MS,
    ),
  )
  for (const session of memory.clashing) if (!clashing.has(session)) ended.set(session, now)
  return { clashing, ended }
}

/** The lines a block takes in one side's file, "41–43" or "41"; `null` when not found. */
export const linesOf = (place: BlockPlace): string | null => {
  if (place.line === null) return null
  return place.lines <= 1 ? String(place.line) : `${place.line}–${place.line + place.lines - 1}`
}

/** What a collision counts: its files, its blocks, those where both only added lines. */
export const countsOf = (
  collision: Collision,
): { readonly files: number; readonly blocks: number; readonly bothAdded: number } => {
  const blocks = collision.files.flatMap((file) => file.blocks)
  return {
    files: collision.files.length + collision.moreFiles,
    blocks: blocks.length,
    bothAdded: blocks.filter((block) => block.bothAdded).length,
  }
}

/** The file's real blocks first, then those where both only added lines (folded). */
export const blocksInOrder = (file: ClashFile) => {
  const indexed = file.blocks.map((block, index) => ({ block, index }))
  return {
    real: indexed.filter(({ block }) => !block.bothAdded),
    added: indexed.filter(({ block }) => block.bothAdded),
  }
}

/** Whether the file raises the chip. */
export const raises = (file: ClashFile): boolean => isRealClash(file)

/** The first line of a file's first real block on `side`, to open it there; `null`: none. */
export const firstLineOf = (file: ClashFile, side: "a" | "b"): number | null => {
  const block = file.blocks.find((one) => !one.bothAdded) ?? file.blocks[0]
  return block?.[side].line ?? null
}

/** The path of `file` in `folder`, for a side that opens it. */
export const absoluteIn = (folder: string, path: string): string =>
  `${folder.replace(/\/+$/, "")}/${path}`

/**
 * The side proposed to keep the lines: the one whose lead session was opened first (`a` when
 * neither is known, or both at once).
 */
export const proposedKeeper = (
  openedA: number | undefined,
  openedB: number | undefined,
): "a" | "b" => (openedA !== undefined && openedB !== undefined && openedB < openedA ? "b" : "a")

/** The other side. */
export const otherSide = (side: "a" | "b"): "a" | "b" => (side === "a" ? "b" : "a")

/** The text of the block `index` of `path`; `undefined` when the check did not keep it. */
export const textOf = (
  texts: ReadonlyArray<ClashBlockText>,
  path: string,
  index: number,
): ClashBlockText | undefined => texts.find((text) => text.path === path && text.index === index)

/**
 * A file's text with its control characters made visible (`\u001b`), tabs and line ends kept:
 * code is shown, never obeyed.
 */
export const visibleCode = (text: string): string =>
  [...text]
    .map((char) => {
      const code = char.charCodeAt(0)
      if (char === "\n" || char === "\t") return char
      return code < 0x20 || code === 0x7f ? `\\u${code.toString(16).padStart(4, "0")}` : char
    })
    .join("")

/** The block `step` away from `current` among `count`, held within them; the first when none. */
export const blockAfter = (current: number | null, step: 1 | -1, count: number): number | null => {
  if (count === 0) return null
  if (current === null) return step === 1 ? 0 : count - 1
  return Math.min(count - 1, Math.max(0, current + step))
}

/** The short form of a commit, as the card names the base. */
export const shortCommit = (commit: string): string => commit.slice(0, 7)

/** What the radar says of one workspace: what it watches and what it could not. */
export interface RadarLine {
  /** The radar is off for the whole app (git too old or missing), and why. */
  readonly off: Text | null
  /** The folders it holds sessions in, watched or not. */
  readonly folders: number
  /** The collisions shown between them. */
  readonly clashes: number
  /** Folders where git took more than 10 s, twice in a row. */
  readonly slow: number
  /** Folders git could not read. */
  readonly unreadable: number
  /** Files the snapshots left out (too large, or beyond the 300th changed). */
  readonly skipped: number
  /** Folders beyond the 12 a workspace is watched in. */
  readonly leftOut: number
}

/** The status line of `workspace`. */
export const radarLineOf = (state: RadarState, workspace: string): RadarLine => {
  const folders = state.folders.filter((folder) => folder.workspace === workspace)
  return {
    off: state.status._tag === "Off" ? state.status.reason : null,
    folders: folders.length,
    clashes: state.collisions.filter((collision) => collision.workspace === workspace).length,
    slow: folders.filter((folder) => folder.state === "slow").length,
    unreadable: folders.filter((folder) => folder.state === "unreadable").length,
    skipped: folders.reduce((sum, folder) => sum + folder.skipped, 0),
    leftOut: state.leftOut.find((one) => one.workspace === workspace)?.count ?? 0,
  }
}

/** The lead session of the side of a collision that sits in `folder` of `workspace`; `null`: none. */
export const clashLeadIn = (
  state: RadarState,
  workspace: string,
  folder: string,
): string | null => {
  for (const collision of state.collisions) {
    if (collision.workspace !== workspace) continue
    for (const side of [collision.a, collision.b]) {
      if (side.folder === folder) return side.sessions[0] ?? null
    }
  }
  return null
}

/** The pattern that ignores `path` alone, added to `ignore` unless it is already there. */
export const ignoreWith = (
  ignore: ReadonlyArray<string>,
  pattern: string,
): ReadonlyArray<string> => (ignore.includes(pattern) ? ignore : [...ignore, pattern])

/** The path of the file the card's `I` ignores: the one holding the focus, else the first that raises. */
export const fileToIgnore = (collision: Collision, focusedPath: string | null): string | null => {
  if (focusedPath !== null && collision.files.some((file) => file.path === focusedPath)) {
    return focusedPath
  }
  return (collision.files.find(raises) ?? collision.files[0])?.path ?? null
}
