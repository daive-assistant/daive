import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { foldName } from "../../shared/sentence.ts"

/** The name a schedule shows: its label, else its file's name. */
export const labelOf = (entry: ScheduleEntry): string =>
  entry.document === null || entry.document.label.trim() === "" ? entry.name : entry.document.label

/**
 * Whether `entry` holds `query`, case, dashes and spaces aside: in its label, its name, or
 * `words` (its action, its folder).
 */
export const matchesQuery = (
  entry: ScheduleEntry,
  query: string,
  words: ReadonlyArray<string>,
): boolean => {
  const wanted = foldName(query)
  if (wanted === "") return true
  return [labelOf(entry), entry.name, ...words].some((one) => foldName(one).includes(wanted))
}
