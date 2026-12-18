/**
 * The way back to the desk from the page `Shift+Enter` opened: where the desk was (the line the
 * cursor was on, the one open, how far it was scrolled) and the page reached, which shows the
 * pill "← Desk · 5 left" until I leave it. Pure.
 */

/** Where the desk was when it opened a page, and that page. */
export interface DeskReturn {
  readonly cursor: string | null
  readonly open: string | null
  readonly scrollTop: number
  /** The page reached, its route with its query (`/sessions/abc?request=r1`). */
  readonly page: string
}

/**
 * What the way back does on `path`:
 * - `desk`: the desk is shown again (the pill, the browser's Back): it takes its place back;
 * - `pill`: on the page reached (its query may have changed), the pill shows;
 * - `drop`: I went elsewhere, the way back is forgotten;
 * - `none`: there is none.
 */
export const backToDeskOf = (
  kept: DeskReturn | null,
  path: string,
): "desk" | "pill" | "drop" | "none" => {
  if (kept === null) return "none"
  const route = routeOf(path)
  if (route === "/") return "desk"
  return route === routeOf(kept.page) ? "pill" : "drop"
}

const routeOf = (path: string): string => path.split("?")[0] ?? path
