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
