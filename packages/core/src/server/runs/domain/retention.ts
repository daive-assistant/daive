import { isEnded, type Run } from "@daive/sdk/contracts"

/** A day, in milliseconds. */
export const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Whether `run` may go on its own at `now`, keeping `keepDays`: it ended (succeeded, failed or
 * cancelled; never under way, waiting, interrupted or abandoning) more than `keepDays` ago.
 */
export const isExpired = (run: Run, now: number, keepDays: number): boolean =>
  isEnded(run.status) &&
  !run.abandoning &&
  run.endedAt !== null &&
  now - run.endedAt > keepDays * DAY_MS

/**
 * The runs to delete at `now`, keeping `keepDays`, by family: a run and all its descendants
 * go together, only when every one of them has expired. So a child whose parent is kept is kept
 * with it, and a parent is kept while one of its children is (no run ever names a parent that is
 * gone because of a purge). A run whose parent is no longer kept heads its own family.
 */
export const purgeable = (
  runs: Iterable<Run>,
  now: number,
  keepDays: number,
): ReadonlyArray<Run> => {
  const all = [...runs]
  const byId = new Map(all.map((run) => [run.id, run]))
  const children = new Map<string, Array<Run>>()
  for (const run of all) {
    if (run.parent === null || !byId.has(run.parent)) continue
    children.set(run.parent, [...(children.get(run.parent) ?? []), run])
  }
  const familyOf = (head: Run): ReadonlyArray<Run> => {
    const seen = new Set<string>()
    const family: Array<Run> = []
    const pending = [head]
    for (let run = pending.pop(); run !== undefined; run = pending.pop()) {
      if (seen.has(run.id)) continue
      seen.add(run.id)
      family.push(run)
      pending.push(...(children.get(run.id) ?? []))
    }
    return family
  }
  return all
    .filter((run) => run.parent === null || !byId.has(run.parent))
    .flatMap((head) => {
      const family = familyOf(head)
      return family.every((run) => isExpired(run, now, keepDays)) ? family : []
    })
}
