import type { Problems } from "../../shared/index.ts"
import { isWithin } from "./asks.ts"

/**
 * The problems an open window sees on the lines Claude wrote, kept in memory per session: what a
 * window says of a file replaces what was said of it, a turn that starts empties its session's, a
 * window that leaves takes its own away. Paths are absolute and resolved. Pure.
 */

/** A problem as a window tells it (`FromEditor.Problems`). */
export interface ProblemItem {
  readonly line: number
  readonly message: string
  readonly source: string | null
}

/** What one window said of one file. */
export interface Reported {
  /** The connection of the window that said it. */
  readonly window: number
  readonly items: ReadonlyArray<ProblemItem>
}

/** By session, by file. */
export type ProblemsBySession = ReadonlyMap<string, ReadonlyMap<string, Reported>>

const withSession = (
  all: ProblemsBySession,
  session: string,
  f: (files: Map<string, Reported>) => void,
): ProblemsBySession => {
  const files = new Map(all.get(session) ?? [])
  f(files)
  const next = new Map(all)
  if (files.size === 0) next.delete(session)
  else next.set(session, files)
  return next
}

/**
 * What `window` says of `file` now: for each session of the window (`held`), its problems are
 * these when Claude's edits of that session touched the file (`touching`), none otherwise.
 */
export const reportProblems = (
  all: ProblemsBySession,
  window: number,
  file: string,
  items: ReadonlyArray<ProblemItem>,
  held: ReadonlyArray<string>,
  touching: ReadonlyArray<string>,
): ProblemsBySession => {
  const kept = items.filter((item) => Number.isInteger(item.line) && item.line >= 1)
  let next = all
  for (const session of held) {
    next = withSession(next, session, (files) => {
      if (kept.length > 0 && touching.includes(session)) files.set(file, { window, items: kept })
      else files.delete(file)
    })
  }
  return next
}

/** What the window `window` said goes with it. */
export const forgetWindow = (all: ProblemsBySession, window: number): ProblemsBySession => {
  let next = all
  for (const [session, files] of all) {
    if (![...files.values()].some((reported) => reported.window === window)) continue
    next = withSession(next, session, (kept) => {
      for (const [file, reported] of files) if (reported.window === window) kept.delete(file)
    })
  }
  return next
}

/** A turn of `session` started: what was said of its lines is no longer known. */
export const forgetSession = (all: ProblemsBySession, session: string): ProblemsBySession => {
  if (!all.has(session)) return all
  const next = new Map(all)
  next.delete(session)
  return next
}

/** Whether a session whose status was `before` and is `now` has just started a turn. */
export const turnStarted = (before: string | undefined, now: string): boolean =>
  now === "running" && before !== "running" && before !== "waiting"

/**
 * The problems of `session`, its files relative to its folder `cwd` when they are in it, in the
 * order of the files then of the lines.
 */
export const problemsFor = (
  all: ProblemsBySession,
  session: string,
  cwd: string | null,
): Problems => {
  const root = cwd?.replace(/\/+$/, "") ?? null
  return [...(all.get(session) ?? new Map<string, Reported>())]
    .map(([file, reported]) => ({
      file:
        root !== null && isWithin(root, file) && file !== root ? file.slice(root.length + 1) : file,
      items: reported.items,
    }))
    .toSorted((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .flatMap(({ file, items }) =>
      items.map((item) => ({ file, line: item.line, message: item.message, source: item.source })),
    )
}
