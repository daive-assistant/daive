import {
  addressOf,
  type DatabaseInfo,
  type FollowState,
  type NotionPage,
  PLUGIN_ID,
  type PropertyInfo,
  type PropertyValue,
} from "../../shared/index.ts"

/** What a page shows beside its title, pure. */

/** The address of a page in Notion: the one Notion gave when it is one of the web, else its own. */
export const notionHref = (page: Pick<NotionPage, "id" | "url">): string =>
  /^https:\/\//i.test(page.url) ? page.url : addressOf(page.id)

/** `Follow`, open on an address or empty, over the page `at`. */
export const followRoute = (address: string, at = `/p/${PLUGIN_ID}`): string =>
  `${at}?new=follow${address === "" ? "" : `&address=${encodeURIComponent(address)}`}`

/** Whether a click follows its link here: not in another tab, nor taken by something else. */
export const followsHere = (event: {
  readonly button: number
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly defaultPrevented: boolean
}): boolean =>
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented)

export interface NamedValue {
  readonly property: PropertyInfo
  readonly value: PropertyValue
}

/** The values of the properties `ids`, in their order, named by `database`; those gone left out. */
const valuesOf = (
  page: NotionPage,
  database: DatabaseInfo | null,
  ids: ReadonlyArray<string>,
): ReadonlyArray<NamedValue> =>
  ids.flatMap((id) => {
    const property = database?.properties.find((one) => one.id === id)
    const value = page.properties[id]
    return property === undefined || value === undefined ? [] : [{ property, value }]
  })

/** How many of the properties I chose to show a row holds; its page has them all. */
const IN_A_ROW = 3

/** What a row shows after its status, its person and its date: what I chose. */
export const extraValuesOf = (
  page: NotionPage,
  { follow, database }: Pick<FollowState, "follow" | "database">,
): ReadonlyArray<NamedValue> =>
  follow.what._tag === "Page" ? [] : valuesOf(page, database, follow.what.show.slice(0, IN_A_ROW))

/** Every property held of a page but those `said` already, in the order Notion gives them. */
export const otherValuesOf = (
  page: NotionPage,
  database: DatabaseInfo | null,
  said: ReadonlyArray<string | null>,
): ReadonlyArray<NamedValue> =>
  valuesOf(
    page,
    database,
    (database?.properties ?? []).map((one) => one.id).filter((id) => !said.includes(id)),
  )

/** Words typed in the palette as a filter of titles and keys: never a filter's syntax. */
export const paletteFilterOf = (query: string): string => {
  const words = query.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim()
  return words === "" ? "" : `title:"${words}" OR key:"${words}"`
}

/** Whether `query` starts one of `commands`, from two letters on. */
export const startsOne = (query: string, commands: ReadonlyArray<string>): boolean => {
  const words = query.trim().toLowerCase()
  return words.length >= 2 && commands.some((one) => one.startsWith(words))
}

/** The items once each: the first of a same key. */
export const once = <A extends { readonly key: string }>(
  items: ReadonlyArray<A>,
): ReadonlyArray<A> => {
  const seen = new Set<string>()
  return items.filter(({ key }) => !seen.has(key) && seen.add(key))
}
