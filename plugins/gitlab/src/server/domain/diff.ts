import type { Value } from "@daive/sdk/contracts"
import { diffStatsOf, type RestDiffs } from "./rest.ts"

/** What happened to a file of a diff. */
export const FILE_CHANGES = ["added", "modified", "renamed", "deleted"] as const
export type FileChange = (typeof FILE_CHANGES)[number]

/** A file a merge request changes. */
export interface FileDiff {
  readonly path: string
  /** Where it was, when it moved. */
  readonly oldPath: string | null
  readonly change: FileChange
  /** The lines it adds and deletes; `null` when GitLab does not give its diff. */
  readonly additions: number | null
  readonly deletions: number | null
  /** Its hunks, empty for a binary file or a move alone; `null` when left out, for its size. */
  readonly diff: string | null
}

/** The diff of a merge request: its files, and their hunks as one text git reads. */
export interface Diff {
  readonly files: ReadonlyArray<FileDiff>
  readonly text: string
  /** Whether something was left out: a file past the limit, or the hunks of one. */
  readonly cut: boolean
}

type RestDiff = RestDiffs[number]

/** The paths of an input, without what leads or ends them (`./`, `/`), empty ones left out. */
export const pathsInputOf = (value: Value | undefined): ReadonlyArray<string> =>
  Array.isArray(value)
    ? value.flatMap((one) => {
        const path = typeof one === "string" ? one.trim().replace(/^\.?\/+|\/+$/g, "") : ""
        return path === "" ? [] : [path]
      })
    : []

const isUnder = (path: string, wanted: string) => path === wanted || path.startsWith(`${wanted}/`)

const changeOf = (file: RestDiff): FileChange =>
  file.new_file === true
    ? "added"
    : file.deleted_file === true
      ? "deleted"
      : file.renamed_file === true
        ? "renamed"
        : "modified"

/** A file's part of the text: git's header, which GitLab leaves out, then its hunks. */
const partOf = (file: RestDiff, change: FileChange, hunks: string): string => {
  const header = [`diff --git a/${file.old_path} b/${file.new_path}`]
  if (change === "added") header.push(`new file mode ${file.b_mode ?? "100644"}`)
  if (change === "deleted") header.push(`deleted file mode ${file.a_mode ?? "100644"}`)
  if (change === "renamed") {
    header.push(`rename from ${file.old_path}`, `rename to ${file.new_path}`)
  }
  if (hunks !== "") {
    header.push(
      change === "added" ? "--- /dev/null" : `--- a/${file.old_path}`,
      change === "deleted" ? "+++ /dev/null" : `+++ b/${file.new_path}`,
    )
  }
  const head = `${header.join("\n")}\n`
  return hunks === "" || hunks.endsWith("\n") ? `${head}${hunks}` : `${head}${hunks}\n`
}

/**
 * The diff GitLab gave (`truncated`: not all of its files), of the files at or under `paths` (all
 * without any), within `limits`: so many files, and so many characters of text. In GitLab's order,
 * a file whose part does not fit in what is left keeps its line, without its hunks, and the next
 * ones still have their chance.
 */
export const diffOf = (
  found: { readonly items: RestDiffs; readonly truncated: boolean },
  paths: ReadonlyArray<string>,
  limits: { readonly files: number; readonly text: number },
): Diff => {
  const wanted = found.items.filter(
    (file) =>
      paths.length === 0 ||
      paths.some((path) => isUnder(file.new_path, path) || isUnder(file.old_path, path)),
  )
  let text = ""
  let cut = found.truncated || wanted.length > limits.files
  const files = wanted.slice(0, limits.files).map((file): FileDiff => {
    const change = changeOf(file)
    const given = file.too_large === true || file.collapsed === true ? null : (file.diff ?? null)
    const part = given === null ? null : partOf(file, change, given)
    const fits = part !== null && text.length + part.length <= limits.text
    if (fits) text += part
    else cut = true
    const stats = given === null ? null : diffStatsOf([file])
    return {
      path: file.new_path,
      oldPath: change === "renamed" ? file.old_path : null,
      change,
      additions: stats?.additions ?? null,
      deletions: stats?.deletions ?? null,
      diff: fits ? given : null,
    }
  })
  return { files, text, cut }
}
