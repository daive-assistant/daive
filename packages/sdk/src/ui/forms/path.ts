import { foldText } from "../primitives/comboboxOptions.ts"

/**
 * The pure part of `PathField`: paths are POSIX (`/`), and may start at the home folder (`~`).
 * Nothing here reads the disk; the host's `browse` does.
 */

/** The folder that holds `path`; null at a root (`/`, `~`). */
export const parentOf = (path: string): string | null => {
  const trimmed = trimSlash(path)
  if (trimmed === "/" || trimmed === "~" || trimmed === "") return null
  const slash = trimmed.lastIndexOf("/")
  if (slash === -1) return null
  if (slash === 0) return "/"
  return trimmed.slice(0, slash)
}

/** Without its trailing slash, except for the root itself. */
export const trimSlash = (path: string): string =>
  path.length > 1 && path.endsWith("/") ? path.replace(/\/+$/, "") || "/" : path

/** The steps of a path for a breadcrumb: `~/code/api` → `~`, `~/code`, `~/code/api`. */
export const crumbsOf = (
  path: string,
): ReadonlyArray<{ readonly label: string; readonly path: string }> => {
  const trimmed = trimSlash(path)
  if (trimmed === "") return []
  const crumbs: Array<{ label: string; path: string }> = []
  const absolute = trimmed.startsWith("/")
  if (absolute) crumbs.push({ label: "/", path: "/" })
  const parts = trimmed.split("/").filter((part) => part !== "")
  let at = absolute ? "" : null
  for (const part of parts) {
    at = at === null ? part : `${at}/${part}`
    crumbs.push({ label: part, path: absolute && !at.startsWith("/") ? `/${at}` : at })
  }
  return crumbs
}

/**
 * Which folder to show for what is typed, and what to filter its entries by: `~/code/` shows
 * `~/code`; `~/code/ap` shows `~/code` filtered by `ap`; an empty field shows `~`.
 */
export const browseTarget = (value: string): { readonly dir: string; readonly filter: string } => {
  const typed = value.trim()
  if (typed === "" || typed === "~") return { dir: "~", filter: "" }
  if (typed === "/") return { dir: "/", filter: "" }
  if (typed.endsWith("/")) return { dir: trimSlash(typed), filter: "" }
  const parent = parentOf(typed)
  if (parent === null) return { dir: "~", filter: typed }
  return { dir: parent, filter: typed.slice(typed.lastIndexOf("/") + 1) }
}

/** The entries whose name starts with the filter, then those that hold it; accents and case aside. */
export const filterEntries = <E extends { readonly name: string }>(
  entries: ReadonlyArray<E>,
  filter: string,
): ReadonlyArray<E> => {
  const wanted = foldText(filter)
  if (wanted === "") return entries
  const starts = entries.filter((entry) => foldText(entry.name).startsWith(wanted))
  const holds = entries.filter(
    (entry) => !foldText(entry.name).startsWith(wanted) && foldText(entry.name).includes(wanted),
  )
  return [...starts, ...holds]
}
