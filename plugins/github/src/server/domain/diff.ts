import type { RestFiles } from "./answers.ts"

/** The files a pull request changes, as GitHub gave them; `truncated`: not all of them. */
export interface FilesRead {
  readonly items: RestFiles
  readonly truncated: boolean
}

/** The lines of a file, as the pull request leaves it, that its hunks show: where a comment may go. */
const shownLines = (patch: string): ReadonlySet<number> => {
  const shown = new Set<number>()
  let at = 0
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line)
    if (hunk !== null) at = Number(hunk[1])
    else if (line.startsWith("+") || line.startsWith(" ")) shown.add(at++)
  }
  return shown
}

/**
 * Whether a comment can go on `line` of the file `path`: GitHub refuses a whole review for one that
 * is not in the diff. `null` when it cannot be told: the file's hunks were not given.
 */
export const isInDiff = (found: FilesRead, path: string, line: number): boolean | null => {
  const file = found.items.find((one) => one.filename === path)
  if (file === undefined) return found.truncated ? null : false
  return file.patch === undefined ? null : shownLines(file.patch).has(line)
}
