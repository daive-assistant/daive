import type { PathCompletion } from "@daive/sdk/contracts"

/**
 * What `@` completes in a session's composer (`ListSessionPaths`), the pure part: how a query is
 * read, which names of a folder it keeps, and how a project's paths rank against it.
 */

/** `query` cut after its last `/`: the folder typed so far (`""`, `src/`, `../../`), and the start of a name. */
export const splitQuery = (query: string): { readonly folder: string; readonly name: string } => {
  const cut = query.lastIndexOf("/")
  return cut === -1
    ? { folder: "", name: query }
    : { folder: query.slice(0, cut + 1), name: query.slice(cut + 1) }
}

/** Lower case, without accents. */
const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/**
 * Whether the name `entry` of a folder's listing starts with what was typed, case and accents
 * aside. A hidden one (`.env`) only once a `.` is typed, as a shell would.
 */
export const startsLike = (entry: string, name: string): boolean =>
  (!entry.startsWith(".") || name.startsWith(".")) && fold(entry).startsWith(fold(name))

/**
 * The entries of a folder that match `name`, folders first, then by name, at most `limit`;
 * `folder` is put before each path. `..` is offered once `.` or `..` is typed.
 */
export const listingOf = (
  folder: string,
  name: string,
  entries: ReadonlyArray<{ readonly name: string; readonly folder: boolean }>,
  limit: number,
): ReadonlyArray<PathCompletion> => {
  const parent: ReadonlyArray<PathCompletion> =
    name === "." || name === ".." ? [{ path: `${folder}..`, kind: "folder" }] : []
  const kept = entries
    .filter((entry) => startsLike(entry.name, name))
    .toSorted(
      (a, b) =>
        Number(b.folder) - Number(a.folder) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }),
    )
    .map(
      (entry): PathCompletion => ({
        path: `${folder}${entry.name}`,
        kind: entry.folder ? "folder" : "file",
      }),
    )
  return [...parent, ...kept].slice(0, limit)
}

/**
 * The files `git ls-files` gave, with the folders they are in, each once: what a query without a
 * `/` is searched in.
 */
export const projectPaths = (files: ReadonlyArray<string>): ReadonlyArray<PathCompletion> => {
  const folders = new Set<string>()
  for (const file of files) {
    let cut = file.lastIndexOf("/")
    while (cut > 0) {
      const folder = file.slice(0, cut)
      if (folders.has(folder)) break
      folders.add(folder)
      cut = folder.lastIndexOf("/")
    }
  }
  return [
    ...[...folders].map((path): PathCompletion => ({ path, kind: "folder" })),
    ...files.map((path): PathCompletion => ({ path, kind: "file" })),
  ]
}

/** Whether the letters of `query` come in `text` in that order. */
const isSubsequence = (text: string, query: string): boolean => {
  let at = 0
  for (const char of text) {
    if (char === query[at]) at++
    if (at === query.length) return true
  }
  return at === query.length
}

/**
 * How well `path` matches `query` (folded): 0 its name whole, 1 its name's start, 2 within its
 * name, 3 within its path, 4 its letters in order; `null` not at all.
 */
const scoreOf = (path: string, query: string): number | null => {
  const folded = fold(path)
  const name = folded.slice(folded.lastIndexOf("/") + 1)
  if (name === query) return 0
  if (name.startsWith(query)) return 1
  if (name.includes(query)) return 2
  if (folded.includes(query)) return 3
  return isSubsequence(folded, query) ? 4 : null
}

/**
 * The paths of a project that match `query` (no `/` in it), best first, then the shortest, then
 * by path, at most `limit`. Hidden paths (a segment starting with `.`) only once `query` starts
 * with a `.`.
 */
export const rankPaths = (
  paths: ReadonlyArray<PathCompletion>,
  query: string,
  limit: number,
): ReadonlyArray<PathCompletion> => {
  const wanted = fold(query)
  const hidden = wanted.startsWith(".")
  const scored: Array<{ readonly completion: PathCompletion; readonly score: number }> = []
  for (const completion of paths) {
    if (!hidden && /(^|\/)\./.test(completion.path)) continue
    const score = scoreOf(completion.path, wanted)
    if (score !== null) scored.push({ completion, score })
  }
  return scored
    .toSorted(
      (a, b) =>
        a.score - b.score ||
        a.completion.path.length - b.completion.path.length ||
        a.completion.path.localeCompare(b.completion.path),
    )
    .slice(0, limit)
    .map((entry) => entry.completion)
}
