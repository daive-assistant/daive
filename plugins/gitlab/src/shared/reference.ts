/**
 * The references of merge requests, read from what someone pastes or what GitLab answers
 * (`group/sub/project!42`, `https://gitlab.example.com/group/project/-/merge_requests/42`), with
 * the care of text that comes from outside: nothing that is not plainly a merge request passes.
 */

/** A merge request, by its project's full path and its number in that project. */
export interface MergeRequestReference {
  readonly project: string
  readonly iid: number
}

/** The largest number GitLab gives (a 32-bit integer). */
const MAX_IID = 2_147_483_647

/** A segment of a GitLab path: letters, digits, `_`, `-`, `.`; not only dots; no `.git` end. */
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,254}$/

const isSegment = (segment: string): boolean =>
  SEGMENT.test(segment) &&
  !/^\.+$/.test(segment) &&
  !segment.endsWith(".git") &&
  !segment.endsWith(".atom") &&
  !segment.endsWith(".")

/** `group/project` with at least two valid segments and at most 20, or `null`. */
export const projectPathOf = (text: string): string | null => {
  const segments = text.split("/")
  if (segments.length < 2 || segments.length > 20) return null
  return segments.every(isSegment) ? segments.join("/") : null
}

const iidOf = (text: string): number | null => {
  if (!/^[1-9][0-9]{0,9}$/.test(text)) return null
  const iid = Number(text)
  return iid <= MAX_IID ? iid : null
}

/** `group/project!42`, as GitLab writes it. */
export const referenceOf = (ref: MergeRequestReference): string => `${ref.project}!${ref.iid}`

/** `group/project!42`, and nothing around it but spaces; `null` otherwise. */
export const parseReference = (text: string): MergeRequestReference | null => {
  const match = /^([^\s!]+)!([0-9]+)$/.exec(text.trim())
  if (match === null) return null
  const project = projectPathOf(match[1] ?? "")
  const iid = iidOf(match[2] ?? "")
  return project === null || iid === null ? null : { project, iid }
}

/**
 * A link to a merge request (`<origin>/<project>/-/merge_requests/<iid>[/<tab>]`, a query or a
 * fragment allowed). With `origin`, only a link of that instance is read: a merge request of
 * another site is not one of mine to open.
 */
export const parseMergeRequestUrl = (
  text: string,
  origin?: string,
): (MergeRequestReference & { readonly origin: string }) | null => {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  if (url.username !== "" || url.password !== "") return null
  if (origin !== undefined && url.origin !== originOf(origin)) return null
  const match = /^\/(.+?)\/-\/merge_requests\/([0-9]+)(?:\/[a-z_]*)?\/?$/.exec(url.pathname)
  if (match === null) return null
  let path: string
  try {
    path = decodeURIComponent(match[1] ?? "")
  } catch {
    return null
  }
  const project = projectPathOf(path)
  const iid = iidOf(match[2] ?? "")
  return project === null || iid === null ? null : { project, iid, origin: url.origin }
}

/** The origin of an instance's address (`https://gitlab.example.com`), or `""` when it is none. */
export const originOf = (address: string): string => {
  try {
    const url = new URL(address)
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : ""
  } catch {
    return ""
  }
}

/** A reference or a link (of `origin`, when given): what "Open by reference" accepts. */
export const parseAnyReference = (text: string, origin?: string): MergeRequestReference | null => {
  const reference = parseReference(text)
  if (reference !== null) return reference
  const link = parseMergeRequestUrl(text, origin)
  return link === null ? null : { project: link.project, iid: link.iid }
}

/** Two paths of the same project: GitLab paths do not tell case apart. */
export const sameProject = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** The page in Daive of the merge request `reference` (`team/api!42`), under the plugin's route. */
export const mergeRequestRouteOf = (reference: string): string => `/p/gitlab/mr/${reference}`

/** The page of a merge request in Daive. */
export const mergeRequestRoute = (ref: MergeRequestReference): string =>
  mergeRequestRouteOf(referenceOf(ref))

/** The tabs of the merge request page: Overview first. */
export const MERGE_REQUEST_TABS = ["overview", "commits", "pipeline", "changes"] as const
export type MergeRequestTab = (typeof MERGE_REQUEST_TABS)[number]

/**
 * The route parameter of the merge request page (`team/api!42` or `team/api!42/pipeline`): its
 * reference and its tab, or `null` when it names none.
 */
export const parseRouteParam = (
  param: string,
): { readonly ref: MergeRequestReference; readonly tab: MergeRequestTab } | null => {
  let text: string
  try {
    text = decodeURIComponent(param)
  } catch {
    return null
  }
  const match = /^(.+![0-9]+)(?:\/([a-z]+))?\/?$/.exec(text)
  if (match === null) return null
  const ref = parseReference(match[1] ?? "")
  if (ref === null) return null
  const named = match[2] ?? "overview"
  const tab = MERGE_REQUEST_TABS.find((one) => one === named)
  return tab === undefined ? null : { ref, tab }
}
