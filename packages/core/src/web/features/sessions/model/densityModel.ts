/**
 * How much of a conversation is drawn: `summary` (my messages, what waits for me, errors, results,
 * the tasks' starts and ends, the last text of each turn; the rest folded under « 9 steps »),
 * `normal`, `everything` (every call on its own line, shells and edits open, thinking open). A
 * fold I make by hand always wins over what a density does by default. Pure.
 */

export type Density = "summary" | "normal" | "everything"

/** Where a density is kept: the session's page, or the small surfaces (a tile, a plugin's panel). */
export type DensityPlace = "page" | "small"

export const DENSITIES: ReadonlyArray<Density> = ["summary", "normal", "everything"]

/** What is kept under `DENSITY_KEY`. */
export interface Densities {
  readonly page: Density
  readonly small: Density
}

/** The `localStorage` key of the densities chosen, for every session. */
export const DENSITY_KEY = "daive.session.density"

export const DEFAULT_DENSITIES: Densities = { page: "normal", small: "summary" }

const isDensity = (value: unknown): value is Density =>
  typeof value === "string" && (DENSITIES as ReadonlyArray<string>).includes(value)

/** What `DENSITY_KEY` holds, read: anything else than `{ version: 1, page, small }` reads as the defaults. */
export const readDensities = (raw: string | null): Densities => {
  if (raw === null) return DEFAULT_DENSITIES
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_DENSITIES
    const { version, page, small } = parsed as Record<string, unknown>
    if (version !== 1 || !isDensity(page) || !isDensity(small)) return DEFAULT_DENSITIES
    return { page, small }
  } catch {
    return DEFAULT_DENSITIES
  }
}

/** `densities` as `DENSITY_KEY` keeps them. */
export const writeDensities = (densities: Densities): string =>
  JSON.stringify({ version: 1, page: densities.page, small: densities.small })

/** The density after `density`, as `v` goes: Summary, Normal, Everything, Summary again. */
export const nextDensity = (density: Density): Density =>
  DENSITIES[(DENSITIES.indexOf(density) + 1) % DENSITIES.length] ?? "normal"

/** The tools whose call opens by default in `everything`: a shell's, an edit's. */
const OPEN_IN_EVERYTHING: ReadonlySet<string> = new Set([
  "Bash",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "Write",
])

/** Whether a call of `tool` is open by default in `density`, before I fold it. */
export const callOpenIn = (density: Density, tool: string): boolean =>
  density === "everything" && OPEN_IN_EVERYTHING.has(tool)

/** Whether a block of thinking is open by default in `density`: `everything` alone. */
export const thinkingOpenIn = (density: Density): boolean => density === "everything"

/** The key of my fold that draws one turn in `normal` while the page is in `summary` (« 9 steps »). */
export const stepsFoldKey = (turn: string) => `steps:${turn}`

/** A row of the conversation as the page measures it, its `seq`s first and last. */
export interface MeasuredRow {
  readonly first: number
  /** `null` for the row being written. */
  readonly last: number | null
  readonly top: number
  readonly bottom: number
}

/** The row I read: the first whose bottom is under the top of the view (`viewTop`); `-1` when none. */
export const readRowOf = (rows: ReadonlyArray<MeasuredRow>, viewTop: number): number =>
  rows.findIndex((row) => row.bottom > viewTop)

/**
 * Where the entry `seq` stands among `rows` once the density changed: the row that holds it, else
 * the last row before it (folded, it is under its « steps »); `-1` when none.
 */
export const rowHolding = (
  rows: ReadonlyArray<Pick<MeasuredRow, "first" | "last">>,
  seq: number,
): number => {
  let found = -1
  for (const [at, row] of rows.entries()) {
    if (row.first > seq) break
    found = at
    if (row.last === null || row.last >= seq) break
  }
  return found
}
