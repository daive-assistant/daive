import { decodeSegment, routeOf } from "@daive/sdk/web"
import { addressOf, idOf, type NoteDraft, PLUGIN_ID } from "../../shared/index.ts"

/** What a note is about, found from the address shown, and how a draft is named. Pure. */

/** The segments of a route, decoded; none when one does not decode. */
const segmentsOf = (path: string): ReadonlyArray<string> => {
  const segments = routeOf(path)
    .split("/")
    .filter((one) => one !== "")
    .map(decodeSegment)
  return segments.includes(null) ? [] : segments.filter((one) => one !== null)
}

/**
 * Whether the page `href` of a target is the one shown at `route`: itself, or a tab under it
 * (`/p/gitlab/mr/team/api!42/changes`), however each is encoded.
 */
export const isShownAt = (href: string, route: string): boolean => {
  const page = segmentsOf(href).join("/")
  const shown = segmentsOf(route).join("/")
  return page !== "" && (shown === page || shown.startsWith(`${page}/`))
}

/**
 * What the page of a plugin at `route` may call its target, to be asked of the catalog
 * (`ListParsedTargets`), the longest first: what follows the page's own name
 * (`/p/gitlab/mr/team/api!42/changes`: `team/api!42/changes`, then `team/api!42`). None for a
 * page that shows no target. What comes back counts only when its page is the one shown.
 */
export const referencesOf = (route: string): ReadonlyArray<string> => {
  const [root, plugin, , ...rest] = segmentsOf(route)
  if (root !== "p" || rest.length === 0) return []
  if (plugin === PLUGIN_ID) {
    const id = idOf(rest[0] ?? "")
    return id === null ? [] : [addressOf(id)]
  }
  return rest.length === 1 ? [rest.join("/")] : [rest.join("/"), rest.slice(0, -1).join("/")]
}

/** The title a draft will have: its first line that says something; `null` without one. */
export const draftTitleOf = (text: string): string | null =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "") ?? null

/** My drafts with what I typed that is not kept yet: a text over its own, one never kept first. */
export const withUnkept = (
  drafts: ReadonlyArray<NoteDraft>,
  unkept: ReadonlyArray<NoteDraft>,
): ReadonlyArray<NoteDraft> => [
  ...unkept.filter(({ id, text }) => text.trim() !== "" && !drafts.some((one) => one.id === id)),
  ...drafts.map((draft) => {
    const typed = unkept.find(({ id }) => id === draft.id)
    return typed === undefined ? draft : { ...draft, text: typed.text, link: typed.link }
  }),
]
