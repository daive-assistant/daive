import type { Session } from "@daive/sdk/contracts"

/**
 * What a session's side (a surface that splits its page: VS Code on its folder) needs that is
 * pure: which side is open for which session, kept across visits, and which file a call of a tool
 * names. Pure.
 */

/** Where the sides left open are kept on this machine: a JSON object, session id → side id. */
export const OPEN_SIDES_KEY = "daive.sessionSide.open"

/** How many sessions' sides are remembered: the most recent ones. */
export const OPEN_SIDES_KEPT = 64

/**
 * What starts the id of a side that shows a target the session works on: `target:<kind>:<id>`,
 * never a plugin's (`<id>`, `<id>.<x>`).
 */
export const TARGET_SIDE = "target:"

/**
 * The core's own side: the session's overview (its subagents, the files Claude edited, its context
 * and cost, the plugins' panels, its details). Never a plugin's id, which has no `:`.
 */
export const OVERVIEW_SIDE = "core:overview"

/** What starts the id of a side that shows one task of the session: `task:<id>`. */
export const TASK_SIDE = "task:"

/** What starts the id of a side that shows a run launched from the session: `run:<id>`. */
export const RUN_SIDE = "run:"

/** The side that shows the task `task`. */
export const taskSideOf = (task: string): string => `${TASK_SIDE}${task}`

/** The task a side shows, `null` for a side that shows none. */
export const taskOfSide = (side: string | null): string | null =>
  side?.startsWith(TASK_SIDE) === true && side.length > TASK_SIDE.length
    ? side.slice(TASK_SIDE.length)
    : null

/** The side that shows the run `run`, launched from the session: the id of its thread of the margin. */
export const runSideOf = (run: string): string => `${RUN_SIDE}${run}`

/** The run a side shows, `null` for a side that shows none. */
export const runOfSide = (side: string | null): string | null =>
  side?.startsWith(RUN_SIDE) === true && side.length > RUN_SIDE.length
    ? side.slice(RUN_SIDE.length)
    : null

/** The sides a session can open: the overview first, then those that exist for it now. */
export const availableSidesOf = (others: ReadonlyArray<string>): ReadonlyArray<string> => [
  OVERVIEW_SIDE,
  ...others,
]

/** The side left open for each session, as stored; anything else stored is left out. */
export const parseOpenSides = (raw: string | null): Readonly<Record<string, string>> => {
  if (raw === null) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {}
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "",
      ),
    )
  } catch {
    return {}
  }
}

/**
 * `open` with `session` now showing `side` (`null`: none open), the most recently set last, only
 * the last `kept` ones remembered.
 */
export const withOpenSide = (
  open: Readonly<Record<string, string>>,
  session: string,
  side: string | null,
  kept: number = OPEN_SIDES_KEPT,
): Readonly<Record<string, string>> => {
  const others = Object.entries(open).filter(([id]) => id !== session)
  const next = side === null ? others : [...others, [session, side] as const]
  return Object.fromEntries(next.slice(-kept))
}

/**
 * The side to show for a session: the one it was left with, when it still exists for it (a plugin
 * may have been turned off since, or not be loaded yet), else none.
 */
export const openSideOf = (
  wanted: string | null,
  available: ReadonlyArray<string>,
): string | null => (wanted !== null && available.includes(wanted) ? wanted : null)

/** The tools whose calls name a file of their own: what a card offers to open in a side. */
const FILE_KEYS: Readonly<Record<string, string>> = {
  Edit: "file_path",
  MultiEdit: "file_path",
  Write: "file_path",
  Read: "file_path",
  NotebookEdit: "notebook_path",
}

/**
 * The file a call of `tool` works on, as its input names it (an absolute path most of the time),
 * `null` for a tool that works on no file of its own (a search, a command) or one that names none.
 */
export const fileOfCall = (tool: string, input: unknown): string | null => {
  const key = FILE_KEYS[tool]
  if (key === undefined || typeof input !== "object" || input === null) return null
  const value = (input as Readonly<Record<string, unknown>>)[key]
  return typeof value === "string" && value.trim() !== "" ? value : null
}

/**
 * What a card of the call `toolUse` asks a side to open: the file it names, by that call; `null`
 * for a call that names none. Each call a new request.
 */
export const sideOpenOfCall = (
  tool: string,
  input: unknown,
  toolUse: string,
): { readonly path: string; readonly toolUse: string } | null => {
  const path = fileOfCall(tool, input)
  return path === null ? null : { path, toolUse }
}

/**
 * Whether the page splits for a side asked to open: what its `onOpen` answers (`handled`: the
 * plugin opened it elsewhere), `split` without one, or when it fails.
 */
export const splitsFor = <R>(
  onOpen: ((request: R) => "split" | "handled") | undefined,
  request: R,
  report: (error: unknown) => void = () => undefined,
): boolean => {
  if (onOpen === undefined) return true
  try {
    return onOpen(request) !== "handled"
  } catch (error) {
    report(error)
    return true
  }
}

/** `/a/b/c.ts` → `c.ts`: what a file is called where only a name fits. */
export const baseNameOf = (path: string): string =>
  path
    .split("/")
    .filter((part) => part !== "")
    .at(-1) ?? path

/** What the model asks of a contributed side: the two things it decides by. */
interface SideLike {
  readonly value: {
    readonly when?: ((session: Session) => boolean) | undefined
    readonly openFileLabel?: unknown
  }
}

/** The sides this session has: those whose `when` accepts it, every session when they give none. */
export const sidesOf = <S extends SideLike>(
  sides: ReadonlyArray<S>,
  session: Session,
): ReadonlyArray<S> => sides.filter(({ value }) => value.when?.(session) ?? true)

/** The sides of the session that take a file: those that said what to offer for one. */
export const fileSidesOf = <S extends SideLike>(sides: ReadonlyArray<S>): ReadonlyArray<S> =>
  sides.filter(({ value }) => value.openFileLabel !== undefined)
