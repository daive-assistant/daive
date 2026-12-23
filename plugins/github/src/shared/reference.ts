/**
 * The references of issues and pull requests, read from what someone pastes or what GitHub answers
 * (`owner/repo#42`, `https://github.com/owner/repo/pull/42`), with the care of text that comes from
 * outside: nothing that is not plainly one passes. On GitHub both share their numbers: a reference
 * does not say which it is, an address does.
 */

/** An issue or a pull request, by its repository's full name and its number there. */
export interface Reference {
  readonly repository: string
  readonly number: number
}

/** The largest number GitHub gives (a 32-bit integer). */
const MAX_NUMBER = 2_147_483_647

/** An owner: letters, digits and hyphens (an underscore for a managed user), not starting with one. */
const OWNER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/

/** A repository's name: letters, digits, `_`, `-`, `.`; not only dots; no `.git` end. */
const NAME = /^[A-Za-z0-9_.-]{1,100}$/

/** `owner/repo`, or `null`. */
export const repositoryNameOf = (text: string): string | null => {
  const [owner = "", name = "", ...more] = text.split("/")
  return more.length === 0 &&
    OWNER.test(owner) &&
    NAME.test(name) &&
    !/^\.+$/.test(name) &&
    !name.endsWith(".git")
    ? `${owner}/${name}`
    : null
}

const numberOf = (text: string): number | null => {
  if (!/^[1-9][0-9]{0,9}$/.test(text)) return null
  const number = Number(text)
  return number <= MAX_NUMBER ? number : null
}

const referenceFrom = (repository: string, number: string): Reference | null => {
  const path = repositoryNameOf(repository)
  const read = numberOf(number)
  return path === null || read === null ? null : { repository: path, number: read }
}

/** `owner/repo#42`, as GitHub writes it. */
export const referenceOf = (ref: Reference): string => `${ref.repository}#${ref.number}`

/** `owner/repo#42`, and nothing around it but spaces; `null` otherwise. */
export const parseReference = (text: string): Reference | null => {
  const match = /^([^\s#]+)#([0-9]+)$/.exec(text.trim())
  return match === null ? null : referenceFrom(match[1] ?? "", match[2] ?? "")
}

/** The origin of a server's address (`https://github.com`), or `""` when it is none. */
export const originOf = (address: string): string => {
  try {
    const url = new URL(address)
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : ""
  } catch {
    return ""
  }
}

/** What a link of GitHub names, and which kind its address says. */
export interface GitHubLink extends Reference {
  readonly kind: "pull_request" | "issue"
}

/**
 * A link to an issue or a pull request (`<origin>/<owner>/<repo>/pull/<n>[/<tab>]`, `/issues/<n>`,
 * a query or a fragment allowed). With `origin`, only a link of that server is read: a pull request
 * of another site is not one of mine to open.
 */
export const parseGitHubUrl = (text: string, origin?: string): GitHubLink | null => {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  if (url.username !== "" || url.password !== "") return null
  if (origin !== undefined && url.origin !== originOf(origin)) return null
  const match = /^\/([^/]+\/[^/]+)\/(pull|issues)\/([0-9]+)(?:\/.*)?$/.exec(url.pathname)
  if (match === null) return null
  const ref = referenceFrom(match[1] ?? "", match[3] ?? "")
  return ref === null ? null : { ...ref, kind: match[2] === "pull" ? "pull_request" : "issue" }
}

/** A reference or a link (of `origin`, when given); its kind when the link says it, else `null`. */
export const parseAnyReference = (
  text: string,
  origin?: string,
): (Reference & { readonly kind: GitHubLink["kind"] | null }) | null => {
  const reference = parseReference(text)
  return reference !== null ? { ...reference, kind: null } : parseGitHubUrl(text, origin)
}

/** Two names of the same repository: GitHub does not tell case apart. */
export const sameRepository = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** The page of a pull request in Daive. */
export const pullRequestRoute = (ref: Reference): string =>
  `/p/github/pr/${ref.repository}/${ref.number}`

/** The page of an issue in Daive. */
export const issueRoute = (ref: Reference): string =>
  `/p/github/issue/${ref.repository}/${ref.number}`

/** Where a reference leads when nothing says whether it is a pull request or an issue: it is asked. */
export const openRoute = (ref: Reference): string =>
  `/p/github/open/${ref.repository}/${ref.number}`

/** The page of what a reference or a link names (`parseAnyReference`). */
export const routeOf = (ref: Reference & { readonly kind: GitHubLink["kind"] | null }): string =>
  ref.kind === null
    ? openRoute(ref)
    : ref.kind === "issue"
      ? issueRoute(ref)
      : pullRequestRoute(ref)

/** The tabs of the pull request page: Overview first. */
export const PULL_REQUEST_TABS = ["overview", "commits", "checks", "changes"] as const
export type PullRequestTab = (typeof PULL_REQUEST_TABS)[number]

/**
 * The route parameter of the pull request page (`acme/api/42` or `acme/api/42/checks`): its
 * reference and its tab, or `null` when it names none.
 */
export const parseRouteParam = (
  param: string,
): { readonly ref: Reference; readonly tab: PullRequestTab } | null => {
  let text: string
  try {
    text = decodeURIComponent(param)
  } catch {
    return null
  }
  const match = /^([^/]+\/[^/]+)\/([0-9]+)(?:\/([a-z]+))?\/?$/.exec(text)
  if (match === null) return null
  const ref = referenceFrom(match[1] ?? "", match[2] ?? "")
  if (ref === null) return null
  const named = match[3] ?? "overview"
  const tab = PULL_REQUEST_TABS.find((one) => one === named)
  return tab === undefined ? null : { ref, tab }
}
