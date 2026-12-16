/**
 * `/` in a session's composer, the pure part: when the list
 * opens, how it ranks, and what Enter does.
 */

/** What a row of the `/` list needs here: its title (`/review-pr`) and description. */
export interface Ranked {
  readonly title: string
  readonly description: string | null
}

/**
 * What follows `/` when the whole message is `/` and one word (`/rev` → `rev`), else `null`:
 * only the first `/` of a message is completed.
 */
export const commandQueryOf = (text: string): string | null => /^\/(\S*)$/.exec(text)?.[1] ?? null

/**
 * The items that match `query`, best first: the name starts with it, then contains it, then the
 * description does; by name within each. Case is ignored; an empty query keeps them all.
 */
export const rankCompletions = <A extends Ranked>(
  items: ReadonlyArray<A>,
  query: string,
): ReadonlyArray<A> => {
  const lower = query.toLowerCase()
  const nameOf = (item: A) => item.title.replace(/^\//, "").toLowerCase()
  const rank = (item: A): number => {
    const name = nameOf(item)
    if (name.startsWith(lower)) return 0
    if (name.includes(lower)) return 1
    if ((item.description ?? "").toLowerCase().includes(lower)) return 2
    return 3
  }
  return items
    .map((item) => ({ item, rank: rank(item), name: nameOf(item) }))
    .filter((one) => one.rank < 3)
    .toSorted((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .map((one) => one.item)
}

/**
 * What Enter does on the active row: send the message as it is when it is exactly that command
 * and the command takes nothing, else complete it.
 */
export const enterOf = (
  text: string,
  item: { readonly title: string; readonly sends: boolean } | undefined,
): "send" | "complete" | "none" =>
  item === undefined ? "none" : item.sends && text === item.title ? "send" : "complete"
