/**
 * What a key does in a session's tile (`SessionTile`): the keys of the session's page, scoped to
 * the tile that has the focus. Pure.
 */

/** The keys of the line « Now », as on the session's page. */
const LINE_KEYS: Readonly<Record<string, TileKeyAction>> = {
  i: "composer",
  ".": "needsMe",
  b: "background",
  w: "work",
}

/** A key pressed inside a tile, as the tile reads it. */
export interface TileKey {
  readonly key: string
  /** Cmd on a Mac, Ctrl elsewhere. */
  readonly mod: boolean
  readonly alt: boolean
  readonly shift: boolean
  /** The focus is where the person types (the composer, a field). */
  readonly typing: boolean
  /** The conversation has turns to search. */
  readonly searchable: boolean
  /** The last answer shows its receipt's line. */
  readonly receipt?: boolean
  /** The last answer's receipt is open on a check to run again. */
  readonly rerun?: boolean
}

/** What a key does in a tile. */
export type TileKeyAction =
  | "search"
  | "previous"
  | "next"
  | "receipt"
  | "rerun"
  | "composer"
  | "needsMe"
  | "background"
  | "work"
  | "density"

/**
 * `search` for `mod+f` (once there are turns), `previous` and `next` for `[` and `]` outside a
 * field (with Option too: a French Mac keyboard types them so), `receipt` for `r` outside a field
 * (once the last answer has its line), `rerun` for `Shift+R` outside a field (once that receipt is
 * open on a check to run again); the keys of the line « Now » outside a field: `composer` for `i`,
 * `needsMe` for `.`, `background` for `b`, `work` for `w`; `density` for `v` outside a field;
 * `null` for any other key, left to the field or the page.
 */
export const tileKeyAction = (press: TileKey): TileKeyAction | null => {
  if (press.mod && !press.alt && !press.shift && press.key.toLowerCase() === "f") {
    return press.searchable ? "search" : null
  }
  if (press.mod || press.typing) return null
  if (press.key === "[") return "previous"
  if (press.key === "]") return "next"
  if (press.key === "r" && !press.alt && !press.shift && press.receipt === true) return "receipt"
  if (press.key === "R" && !press.alt && press.shift && press.rerun === true) return "rerun"
  if (press.alt || press.shift) return null
  if (press.key === "v") return "density"
  return LINE_KEYS[press.key] ?? null
}
