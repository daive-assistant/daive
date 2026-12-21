import { fingerprint, type Value } from "@daive/sdk/contracts"
import type { Here } from "../../shared/machine.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"

/** The fingerprint of a moment, as `Here.when` keeps it. */
export const momentOf = (when: unknown): string => fingerprint(when as Value)

/**
 * Every schedule: each file of the folder with what this machine knows of it, and each schedule
 * this machine knows whose file is gone (`gone`), by name. Pure: the RPCs and the sync read it.
 */
export const entriesOf = (
  files: ReadonlyArray<ScheduleEntry>,
  known: Readonly<Record<string, Here>>,
  folder: string,
): ReadonlyArray<ScheduleEntry> => {
  const kept = files.map((file) => ({ ...file, here: known[file.name] ?? null }))
  const gone = Object.entries(known)
    .filter(([name]) => !files.some((file) => file.name === name))
    .map(
      ([name, here]): ScheduleEntry => ({
        name,
        document: null,
        issues: [],
        digest: "",
        file: `${folder}/${name}.json`,
        state: "gone",
        here,
      }),
    )
  return [...kept, ...gone].toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/**
 * What this machine knows once the moments that changed in the files are seen: each schedule whose
 * moment is no longer the one its `from` was set for rings from `now` on, so that a time moved into
 * the past does not ring late; a pause in progress keeps its date. `known` itself when nothing moved.
 */
export const movedFrom = (
  known: Readonly<Record<string, Here>>,
  files: ReadonlyArray<ScheduleEntry>,
  now: number,
): Readonly<Record<string, Here>> => {
  let moved: Record<string, Here> | null = null
  for (const file of files) {
    const here = known[file.name]
    if (here === undefined || file.document === null) continue
    const when = momentOf(file.document.when)
    if (when === here.when) continue
    const paused = here.from === null || here.from > now
    moved ??= { ...known }
    moved[file.name] = { ...here, when, from: paused ? here.from : now }
  }
  return moved ?? known
}
