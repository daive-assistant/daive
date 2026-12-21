import type { GitFile } from "@daive/sdk/contracts"

/**
 * What a snapshot of a checkout reads of git (`GitSnapshots`). Pure.
 */

/** At most this many changed files go in a snapshot, each of 1 MiB at most. */
export const SNAPSHOT_FILES_AT_MOST = 300
export const SNAPSHOT_FILE_BYTES = 1024 * 1024
/** `update-index` takes this many paths at a time. */
export const SNAPSHOT_BATCH = 100

/** A key of the store: a session's id, never a path. */
export const isSnapshotKey = (key: string): boolean => /^[A-Za-z0-9_-]{1,80}$/.test(key)

/** A tree's id, as git writes it (SHA-1 or SHA-256). */
export const isTreeId = (tree: string): boolean => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(tree)

/**
 * The paths of a status to write in a snapshot: a path that ends with `/` (a repository inside the
 * checkout) is left out, and so is each one beyond `atMost`, counted in `beyond`.
 */
export const snapshotPathsOf = (
  files: ReadonlyArray<GitFile>,
  atMost = SNAPSHOT_FILES_AT_MOST,
): { readonly paths: ReadonlyArray<string>; readonly beyond: number } => {
  const paths: Array<string> = []
  let beyond = 0
  for (const file of files) {
    if (file.path === "" || file.path.endsWith("/")) continue
    if (paths.length >= atMost) beyond++
    else paths.push(file.path)
  }
  return { paths, beyond }
}

/** `list` cut in pieces of `size`. */
export const batchesOf = <A>(list: ReadonlyArray<A>, size = SNAPSHOT_BATCH): Array<Array<A>> => {
  const batches: Array<Array<A>> = []
  for (let at = 0; at < list.length; at += size) batches.push(list.slice(at, at + size))
  return batches
}

/** `A`, `M`, `D`, `T` of `diff-tree` as the porcelain code the Changes tab reads. */
const CODE_OF: Readonly<Record<string, string>> = { A: "A ", M: " M", D: " D", T: " T" }

/**
 * `git diff-tree -r --name-status -z --no-renames <from> <to>`: `<code>\0<path>\0` per file. A
 * record a cut output halved is dropped.
 */
export const parseNameStatus = (
  output: string,
): ReadonlyArray<{ readonly path: string; readonly status: string }> => {
  const parts = output.split("\0")
  const files: Array<{ path: string; status: string }> = []
  for (let at = 0; at + 1 < parts.length; at += 2) {
    const code = parts[at] ?? ""
    const path = parts[at + 1] ?? ""
    // The last path is only whole when a NUL follows it.
    if (at + 2 >= parts.length) break
    if (path === "" || code === "") continue
    files.push({ path, status: CODE_OF[code[0] ?? ""] ?? " M" })
  }
  return files
}
