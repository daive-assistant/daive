import { useCallback } from "react"
import type { Text } from "../contracts/index.ts"
import {
  decodeSegment,
  matchPath,
  navigate,
  pluginPageOf,
  queryOf,
  routeOf,
  usePath,
} from "./router.tsx"
import { useCoreRoutes } from "./shell.ts"
import { useSlots } from "./slots.tsx"

/**
 * The routing contract of a surface that has routes of its own a plugin offers routes
 * while it runs (`WebPlugin.routes`), which the core lists in the sidebar, titles the window with
 * and knows when a link names them; a surface follows the part of the route under its base
 * (`useSubRoute`) and changes it; a link to the app is checked against the routes that exist
 * (`useResolveRoute`). The core knows no plugin: it reads what each one offers.
 */

/** The longest route a link may name, query included. */
export const ROUTE_MAX_LENGTH = 2000

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
const UNSAFE_ROUTE = /[\u0000-\u001f\u007f\s\\]/

/**
 * Whether `to` has the shape of a route of the app: an absolute path (`/sessions/abc?x=1`), not
 * `//host` nor a scheme, without spaces, control characters or backslashes, not too long, no `.`
 * or `..` segment, and every segment decodes (no malformed `%`). Whether the route exists is
 * `useResolveRoute`'s.
 */
export const isAppRoute = (to: string): boolean => {
  if (to.length === 0 || to.length > ROUTE_MAX_LENGTH) return false
  if (!to.startsWith("/") || to.startsWith("//") || UNSAFE_ROUTE.test(to)) return false
  const segments = routeOf(to).split("/").slice(1)
  return segments.every(
    (segment) => segment !== "." && segment !== ".." && decodeSegment(segment) !== null,
  )
}

/** A part of a route under a base: its path (`/mr/42`, `/` at the base) and its query. */
export interface SubRoute {
  readonly path: string
  readonly query: string
}

/**
 * The part of `path` under `base` (`/p/pages/board` in `/p/pages/board/mr/42?x=1` gives
 * `{ path: "/mr/42", query: "x=1" }`), or `null` when `path` is not at or under `base`.
 */
export const subRouteOf = (base: string, path: string): SubRoute | null => {
  const route = routeOf(path)
  const at = path.indexOf("?")
  const query = at === -1 ? "" : path.slice(at + 1)
  if (route === base) return { path: "/", query }
  if (!route.startsWith(`${base}/`)) return null
  const rest = route.slice(base.length)
  return { path: rest === "/" ? "/" : rest.replace(/\/+$/, ""), query }
}

/**
 * The route of `sub` (`/mr/42?x=1`, a route of its own as `isAppRoute` checks it) under `base`, or
 * `null` when `sub` is not one.
 */
export const joinSubRoute = (base: string, sub: string): string | null => {
  if (!isAppRoute(sub)) return null
  const route = routeOf(sub)
  const at = sub.indexOf("?")
  const query = at === -1 ? "" : sub.slice(at)
  const joined = route === "/" ? base : `${base}${route.replace(/\/+$/, "")}`
  return joined.length + query.length > ROUTE_MAX_LENGTH ? null : `${joined}${query}`
}

/** The first of `patterns` (as `matchPath` reads them) that `path` matches, with its parameters. */
export const firstMatch = <P extends { readonly path: string }>(
  patterns: ReadonlyArray<P>,
  path: string,
): { readonly pattern: P; readonly params: Readonly<Record<string, string>> } | null => {
  for (const pattern of patterns) {
    const params = matchPath(pattern.path, path)
    if (params !== null) return { pattern, params }
  }
  return null
}

/** The query of a sub-route as a plain record: each key's first value. */
export const queryRecordOf = (query: string): Readonly<Record<string, string>> => {
  const record: Record<string, string> = {}
  for (const [key, value] of queryOf(`?${query}`)) {
    if (!(key in record)) record[key] = value
  }
  return record
}

/** The part of the route shown under `base`, followed as it changes, and how to change it. */
export interface SubRouteState extends SubRoute {
  /** Shows `sub` under the base; a sub-route that is not one is ignored (`false`). */
  readonly go: (sub: string, options?: { readonly replace?: boolean }) => boolean
}

/**
 * The part of the route under `base` (a page's own route), as it changes, and `go` to show another
 * one under it: what a page with sub-routes of its own reads. `/` while the route shown is
 * not under `base`.
 */
export const useSubRoute = (base: string): SubRouteState => {
  const path = usePath()
  const sub = subRouteOf(base, path) ?? { path: "/", query: "" }
  const go = useCallback(
    (to: string, options?: { readonly replace?: boolean }) => {
      const joined = joinSubRoute(base, to)
      if (joined === null) return false
      navigate(joined, options)
      return true
    },
    [base],
  )
  return { path: sub.path, query: sub.query, go }
}

/** What a route of the app is: its title, and the plugin whose page it is (`null`: the core's). */
export interface ResolvedRoute {
  readonly title: Text
  readonly plugin: string | null
}

/**
 * Whether a route exists in this Daive now, and what it is: a core route, a page of a plugin that
 * runs, or `null` (not a route, or a plugin that does not run). What a frame's link to the app is
 * checked against.
 */
export const useResolveRoute = (): ((to: string) => ResolvedRoute | null) => {
  const core = useCoreRoutes()
  const { pages } = useSlots()
  return useCallback(
    (to: string) => {
      if (!isAppRoute(to)) return null
      const route = routeOf(to)
      const ofCore = firstMatch(
        core.map((one) => ({ path: one.pattern, title: one.title })),
        route,
      )
      if (ofCore !== null) return { title: ofCore.pattern.title, plugin: null }
      const inPlugin = pluginPageOf(route)
      if (inPlugin === null) return null
      const { plugin, rest } = inPlugin
      const page = firstMatch(
        pages.filter((one) => one.plugin === plugin).map((one) => one.value),
        rest,
      )
      if (page === null) return null
      return { title: page.pattern.title, plugin }
    },
    [core, pages],
  )
}
