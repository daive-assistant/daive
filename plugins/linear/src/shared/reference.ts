/**
 * The keys of issues (`ENG-7`), read from what someone types or pastes, and from Linear's links
 * (`https://linear.app/acme/issue/ENG-7/round-vat`): nothing that is not plainly a key passes.
 * `UTF-8` and `ISO-9001` have the shape of a key: only a team the copy knows makes one an issue.
 */

/** A key: a team's key (a capital letter, then capitals or digits, 7 at most), `-`, a number. */
const KEY = /^([A-Z][A-Z0-9]{0,6})-([1-9][0-9]{0,8})$/

/** An issue's key and its parts. */
export interface IssueKey {
  readonly key: string
  readonly team: string
  readonly number: number
}

/** `ENG-7`, and nothing around it but spaces; `null` otherwise. */
export const parseKey = (text: string): IssueKey | null => {
  const match = KEY.exec(text.trim())
  if (match === null) return null
  const team = match[1] ?? ""
  const number = Number(match[2])
  return { key: `${team}-${number}`, team, number }
}

/**
 * A link to an issue of Linear (`https://linear.app/<workspace>/issue/<KEY>[/<slug>]`, a query or
 * a fragment allowed): its key, or `null`.
 */
export const parseIssueUrl = (text: string): IssueKey | null => {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.hostname !== "linear.app") return null
  const parts = url.pathname.split("/").filter((part) => part !== "")
  if (parts.length < 3 || parts[1] !== "issue") return null
  return parseKey(parts[2] ?? "")
}

/** The page of an issue, under the plugin's own routes (`pages`). */
export const ISSUE_PATH = "/issue/:key"

/** The page of an issue in Daive: a route of the app. */
export const issueRoute = (key: string): string => `/p/linear/issue/${key}`

/**
 * The repository a remote points at, as a folder rule names it (never a workspace's id, which only
 * exists on my machine): `git.example.com/acme/web` for `git@git.example.com:acme/web.git` or
 * `https://git.example.com/acme/web`; for a remote on disk (`/srv/git/acme/web.git`, `file://…`,
 * as a sandbox's), its last two segments, `acme/web`. `null` without a remote: such a folder
 * cannot be a rule's.
 */
export const repositoryOf = (remote: string | null): string | null => {
  if (remote === null) return null
  const text = remote.trim()
  const local = text
    .replace(/^file:\/\//, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
  if (local.startsWith("/")) {
    const segments = local.split("/").filter((one) => one !== "")
    return segments.length < 2 ? null : segments.slice(-2).join("/")
  }
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(.+)$/.exec(text)
  const url = /^(?:https?|ssh|git|git\+ssh):\/\/(?:[^@/\s]+@)?([^/:\s]+)(?::\d+)?\/(.+)$/.exec(text)
  const match = url ?? (text.includes("://") ? null : scp)
  if (match === null) return null
  const host = (match[1] ?? "").toLowerCase()
  const path = (match[2] ?? "")
    .replace(/[?#].*$/, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
  return host === "" || path === "" ? null : `${host}/${path}`
}

/** Whether two repositories, as rules name them, are one: case aside. */
export const sameRepository = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** A repository as a sentence says it: its path, without its host (`acme/web`). */
export const shownRepository = (repository: string): string => {
  const segments = repository.split("/")
  return segments.length > 2 && (segments[0] ?? "").includes(".")
    ? segments.slice(1).join("/")
    : repository
}

/**
 * Whether a branch names the issue `key`: Linear's own branch for it, or its key as a word of the
 * branch, case aside (`eng-40-reject-empty-files`, `ada/eng-40-…`; never `eng-400`).
 */
export const branchNames = (branch: string, key: string, branchName: string | null): boolean => {
  if (branchName !== null && branchName !== "" && branch === branchName) return true
  const escaped = key.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^0-9])`).test(branch.toLowerCase())
}

/**
 * The keys a branch names (`ada/eng-31-export` → `ENG-31`), each once, in order: only those of the
 * teams in `teams` (keys, case aside), so that `utf-8` names nothing. A number never starts with 0,
 * and a key is a word of the branch (`eng-400` is not `ENG-40`). Pure.
 */
export const keysIn = (branch: string, teams: ReadonlyArray<string>): ReadonlyArray<string> => {
  const known = new Set(teams.map((team) => team.toUpperCase()))
  const found: Array<string> = []
  for (const match of branch.matchAll(
    /(?:^|[^A-Za-z0-9])([A-Za-z][A-Za-z0-9]{0,6})-([1-9][0-9]{0,8})(?![0-9])/g,
  )) {
    const team = (match[1] ?? "").toUpperCase()
    const key = `${team}-${match[2] ?? ""}`
    if (known.has(team) && !found.includes(key)) found.push(key)
  }
  return found
}
