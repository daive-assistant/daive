/**
 * The addresses of Notion, read from what someone pastes or what a text holds, with the care of
 * text that comes from outside: only the ids are kept, never the title an address carries, and
 * nothing is asked of Notion. Pure, read by every side.
 */

/** What an address of Notion names. */
export interface NotionAddress {
  /**
   * The id of a page, or of a database: the address does not say which. Lower case, with its
   * dashes, as Notion's API gives it.
   */
  readonly id: string
  /** The view it shows (`?v=`), for a database; `null` without one. */
  readonly view: string | null
}

const UUID = /^([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})$/i

/** The id at the end of a path segment, alone or after a title (`Export-as-CSV-<32 digits>`). */
const AT_END =
  /(?:^|-)([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

/** The hosts Notion serves its pages from. */
const HOSTS: ReadonlySet<string> = new Set(["app.notion.com", "notion.so", "www.notion.so"])

const isHost = (host: string): boolean =>
  HOSTS.has(host) || /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.notion\.site$/.test(host)

/**
 * An id of Notion, with or without its dashes, nothing around it but spaces, as the API gives it;
 * `null` when `text` is not one.
 */
export const idOf = (text: string): string | null => {
  const match = UUID.exec(text.trim())
  return match === null ? null : match.slice(1).join("-").toLowerCase()
}

/** An id as an address writes it: 32 digits, no dash. */
export const compactId = (id: string): string => id.replaceAll("-", "")

/**
 * The address `text` is, or `null`: an `https` address of `app.notion.com`, `notion.so`,
 * `www.notion.so` or a `*.notion.site`, whose path ends with an id. An address that shows a page
 * over a database (`?p=`) names that page. A fragment (a block of the page) is left out.
 */
export const parseAddress = (text: string): NotionAddress | null => {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.port !== "") return null
  if (url.username !== "" || url.password !== "") return null
  if (!isHost(url.hostname)) return null
  const last = url.pathname.replace(/\/+$/, "").split("/").at(-1) ?? ""
  const id = idOf(AT_END.exec(last)?.[1] ?? "")
  if (id === null) return null
  const peeked = idOf(url.searchParams.get("p") ?? "")
  if (peeked !== null) return { id: peeked, view: null }
  return { id, view: idOf(url.searchParams.get("v") ?? "") }
}

/** The page `text` names by its id or by its address, or `null`. */
export const parsePage = (text: string): string | null =>
  idOf(text) ?? parseAddress(text)?.id ?? null

/** The address of the page `id`, when Notion did not give its own. */
export const addressOf = (id: string): string => `https://app.notion.com/p/${compactId(id)}`
