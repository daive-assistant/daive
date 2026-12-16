import { type AnchorHTMLAttributes, useMemo, useSyncExternalStore } from "react"

/**
 * The route of the app is the hash of its URL: `#/sessions/abc` is `/sessions/abc`. A hash needs
 * nothing of the server, which serves one page whatever the route.
 */
const currentPath = () => {
  const hash = window.location.hash.replace(/^#/, "")
  return hash === "" ? "/" : hash
}

const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange)
  return () => window.removeEventListener("hashchange", onChange)
}

/** The route shown, with its query (`/sessions?state=open`), read again as it changes. */
export const usePath = (): string => useSyncExternalStore(subscribe, currentPath)

/** The route without its query: `/sessions?state=open` is `/sessions`. */
export const routeOf = (path: string): string => path.split("?")[0] ?? path

/** The query of `path`: what follows `?` after the route. */
export const queryOf = (path: string): URLSearchParams => {
  const at = path.indexOf("?")
  return new URLSearchParams(at === -1 ? "" : path.slice(at + 1))
}

/** The query of the route shown (`?state=open`), read again as it changes. */
export const useQuery = (): URLSearchParams => {
  const path = usePath()
  return useMemo(() => queryOf(path), [path])
}

/**
 * The query of the address now, read when called: what a change builds on, as a `navigate`
 * made a moment ago may not be rendered yet (its `hashchange` comes later).
 */
export const currentQuery = (): URLSearchParams => queryOf(currentPath())

/** The route of the address now, without its query, read when called (see `currentQuery`). */
export const currentRoute = (): string => routeOf(currentPath())

/** Shows the route `to`; `replace` leaves no entry in the history (a redirect). */
export const navigate = (to: string, options?: { readonly replace?: boolean }) => {
  if (options?.replace === true) {
    window.location.replace(`${window.location.pathname}${window.location.search}#${to}`)
    return
  }
  window.location.hash = to
}

/** The `href` of a link to the route `to`. */
export const hrefOf = (to: string) => `#${to}`

/**
 * A segment of a route decoded, or `null` when it holds a malformed `%` (`%E0`, `%zz`): an address
 * typed or pasted by hand must never break the app, it is just no route.
 */
export const decodeSegment = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

/** The segments of a route, as written, without the empty ones and without the query. */
const segmentsOf = (path: string): ReadonlyArray<string> =>
  routeOf(path)
    .split("/")
    .filter((segment) => segment !== "")

/**
 * The parameters of `path` read as `pattern`, or `null` when it is another route. A segment
 * `:name` takes one segment; a last segment `*` takes the rest, given as `*`. Each parameter is
 * decoded once; a segment that does not decode (a malformed `%`) matches nothing.
 */
export const matchPath = (pattern: string, path: string): Record<string, string> | null => {
  const wanted = pattern.split("/").filter((segment) => segment !== "")
  const given = segmentsOf(path)
  const params: Record<string, string> = {}
  for (const [index, segment] of wanted.entries()) {
    if (segment === "*") {
      const rest: Array<string> = []
      for (const one of given.slice(index)) {
        const decoded = decodeSegment(one)
        if (decoded === null) return null
        rest.push(decoded)
      }
      params["*"] = rest.join("/")
      return params
    }
    const value = given[index]
    if (value === undefined) return null
    if (segment.startsWith(":")) {
      const decoded = decodeSegment(value)
      if (decoded === null) return null
      params[segment.slice(1)] = decoded
    } else if (segment !== value) return null
  }
  return given.length === wanted.length ? params : null
}

/**
 * The plugin whose page `path` is (`/p/<id>/<rest>`): its id, decoded, and the rest of the route
 * as written (`/items/3`, `/` at the plugin's root), for the plugin's own patterns to be matched
 * against it, decoded once there. `null` for a route of the core or one that does not decode.
 */
export const pluginPageOf = (
  path: string,
): { readonly plugin: string; readonly rest: string } | null => {
  const found = matchPath("/p/:plugin/*", path)
  if (found?.plugin === undefined) return null
  return { plugin: found.plugin, rest: `/${segmentsOf(path).slice(2).join("/")}` }
}

/** A link to the route `to`. */
export const Link = ({
  to,
  ...props
}: { readonly to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) => (
  <a href={hrefOf(to)} {...props} />
)

/** The route of the page `path` of the plugin `id`; every plugin's pages are under its own id. */
export const pluginRoute = (id: string, path = "/") => `/p/${id}${path === "/" ? "" : path}`
