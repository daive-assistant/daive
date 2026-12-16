/** Added and removed lines of one file; `null` for a binary file. */
export interface LineCounts {
  readonly additions: number
  readonly deletions: number
}

/**
 * `git diff --numstat -z --no-renames`: `<added>\t<removed>\t<path>\0` per file, `-\t-` for a
 * binary one. A record a cut output halved is dropped.
 */
export const parseNumstat = (output: string): ReadonlyMap<string, LineCounts | null> => {
  const records = output.split("\0")
  // The last record is "" after a final NUL, or the piece a cap halved: never a whole one.
  records.pop()
  const counts = new Map<string, LineCounts | null>()
  for (const record of records) {
    const [added = "", removed = "", ...rest] = record.split("\t")
    const path = rest.join("\t")
    if (path === "") continue
    counts.set(
      path,
      added === "-" || removed === "-"
        ? null
        : { additions: Number(added) || 0, deletions: Number(removed) || 0 },
    )
  }
  return counts
}

/** Whether a patch says the file is binary (`Binary files a/x and b/x differ`). */
export const isBinaryPatch = (patch: string): boolean =>
  /^Binary files .* differ$/m.test(patch) || patch.includes("\nGIT binary patch\n")
