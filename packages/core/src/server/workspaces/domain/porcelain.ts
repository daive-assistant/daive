import type { GitFile, GitStatus } from "@daive/sdk/contracts"

/**
 * Readers of what git prints for machines (`--porcelain -z`). Pure: they read text that may have
 * been cut at the output cap, and drop the last record when it may be partial.
 */

/** At most this many changed files are kept in a status; beyond, `truncated` says so. */
export const STATUS_FILES_AT_MOST = 500

/** `.` means "unchanged" in porcelain v2; v1 and the web show a space. */
const codeOf = (xy: string) => xy.replaceAll(".", " ")

/**
 * `git status --porcelain=v2 --branch -z` → a `GitStatus`. `cut`: the output was cut at the cap,
 * so its last record may be partial (dropped) and the list is truncated.
 */
export const parseStatus = (
  output: string,
  cut: boolean,
  filesAtMost = STATUS_FILES_AT_MOST,
): GitStatus => {
  const records = output.split("\0")
  // The text ends with a NUL when whole: the last piece is empty, or partial when cut.
  records.pop()
  let branch: string | null = null
  let upstream: string | null = null
  let ahead = 0
  let behind = 0
  const files: Array<GitFile> = []
  let truncated = cut
  for (let index = 0; index < records.length; index++) {
    const record = records[index] ?? ""
    if (record.startsWith("# ")) {
      const [, name = "", ...rest] = record.split(" ")
      const value = rest.join(" ")
      if (name === "branch.head") branch = value === "(detached)" ? null : value
      else if (name === "branch.upstream") upstream = value
      else if (name === "branch.ab") {
        const match = /^\+(\d+) -(\d+)$/.exec(value)
        if (match !== null) {
          ahead = Number(match[1])
          behind = Number(match[2])
        }
      }
      continue
    }
    const kind = record[0]
    let file: GitFile | null = null
    if (kind === "1") file = { code: codeOf(record.slice(2, 4)), path: fieldsAfter(record, 8) }
    else if (kind === "2") {
      file = { code: codeOf(record.slice(2, 4)), path: fieldsAfter(record, 9) }
      // The original path follows as its own record.
      index++
    } else if (kind === "u") file = { code: record.slice(2, 4), path: fieldsAfter(record, 10) }
    else if (kind === "?") file = { code: "??", path: record.slice(2) }
    if (file === null) continue
    if (files.length >= filesAtMost) {
      truncated = true
      break
    }
    files.push(file)
  }
  return { branch, upstream, ahead, behind, files, truncated }
}

/** What follows the first `count` space-separated fields of `record`: a path may hold spaces. */
const fieldsAfter = (record: string, count: number) => {
  let at = 0
  for (let field = 0; field < count; field++) {
    const next = record.indexOf(" ", at)
    if (next === -1) return ""
    at = next + 1
  }
  return record.slice(at)
}

/** A worktree as `git worktree list --porcelain -z` says it. */
export interface ListedWorktree {
  readonly path: string
  readonly head: string | null
  /** The short branch name; `null`: detached HEAD, or bare. */
  readonly branch: string | null
  readonly bare: boolean
  /** The lock reason, `""` when locked without one; `null`: not locked. */
  readonly locked: string | null
  readonly prunable: boolean
}

/**
 * `git worktree list --porcelain -z` → its worktrees, the main checkout first. Attributes end with
 * a NUL, a worktree with an empty one. `cut`: the last worktree may be partial and is dropped.
 */
export const parseWorktrees = (output: string, cut: boolean): ReadonlyArray<ListedWorktree> => {
  const blocks: Array<Array<string>> = [[]]
  for (const attribute of output.split("\0")) {
    if (attribute === "") blocks.push([])
    else blocks[blocks.length - 1]?.push(attribute)
  }
  const whole = cut ? blocks.slice(0, -1) : blocks
  return whole.flatMap((attributes) => {
    let path: string | null = null
    let head: string | null = null
    let branch: string | null = null
    let bare = false
    let locked: string | null = null
    let prunable = false
    for (const attribute of attributes) {
      const space = attribute.indexOf(" ")
      const name = space === -1 ? attribute : attribute.slice(0, space)
      const value = space === -1 ? "" : attribute.slice(space + 1)
      if (name === "worktree") path = value
      else if (name === "HEAD") head = value
      else if (name === "branch") branch = value.replace(/^refs\/heads\//, "")
      else if (name === "bare") bare = true
      else if (name === "locked") locked = value
      else if (name === "prunable") prunable = true
    }
    return path === null ? [] : [{ path, head, branch, bare, locked, prunable }]
  })
}

/**
 * `git rev-list --left-right --count <default>...<branch>` → how far the branch is from the
 * default one: the left side is what the branch lacks (behind), the right what it adds (ahead).
 */
export const parseLeftRight = (
  output: string,
): { readonly ahead: number; readonly behind: number } | null => {
  const match = /^(\d+)\s+(\d+)\s*$/.exec(output.trim())
  return match === null ? null : { behind: Number(match[1]), ahead: Number(match[2]) }
}
