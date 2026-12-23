/** Tooling › Events. */
export const LIST = "/events"

/** The editor of my event `name`; `claude` unfolds Claude beside it. */
export const mineRoute = (name: string, claude = false): string =>
  `${LIST}/mine/${encodeURIComponent(name)}${claude ? "?claude=1" : ""}`

/** The editor of the draft `id`. */
export const draftRoute = (id: string, claude = false): string =>
  `${LIST}/drafts/${id}${claude ? "?claude=1" : ""}`

/** The page of an event a plugin or Daive gives, by its whole name. */
export const givenRoute = (name: string): string => `${LIST}/from/${encodeURIComponent(name)}`

/** « New event »: empty, or a copy of the event whose whole name is `from`. */
export const newRoute = (
  options: { readonly from?: string; readonly claude?: boolean } = {},
): string => {
  const query = new URLSearchParams()
  if (options.from !== undefined) query.set("from", options.from)
  if (options.claude === true) query.set("claude", "1")
  const search = query.toString()
  return `${LIST}/new${search === "" ? "" : `?${search}`}`
}
