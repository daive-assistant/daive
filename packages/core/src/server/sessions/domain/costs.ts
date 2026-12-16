/**
 * How a process of Claude Code counts toward its session's total. `costBefore` is the session's
 * total when the process opened; `continues` says whether the process carries on from it, which
 * its first answer with a total tells (`null` until then).
 */
export interface ProcessCount {
  readonly costBefore: number
  readonly continues: boolean | null
}

/**
 * The session's total after an answer whose process reported `reported`. Claude Code counts a
 * running total per process; a resumed process carries on from the total its transcript saved, when
 * it saved one, and starts from nothing otherwise. Its first total tells which: at least what the
 * session had cost, it carries on; below, it started over and adds to it. An answer more costly
 * than the whole session before it, in a process that started over, is read as carrying on: the
 * total then misses what came before. No total, or zero (a crash): the session's stays as it was.
 * Pure.
 */
export const totalAfter = (
  process: ProcessCount,
  current: number,
  reported: number | null,
): { readonly total: number; readonly continues: boolean | null } => {
  if (reported === null || reported <= 0) return { total: current, continues: process.continues }
  const continues = process.continues ?? (process.costBefore > 0 && reported >= process.costBefore)
  return { total: (continues ? 0 : process.costBefore) + reported, continues }
}
