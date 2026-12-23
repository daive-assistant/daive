import { type TargetRef, targetKey } from "@daive/sdk/contracts"
import { pluginRoute } from "@daive/sdk/web"
import { PagesPlugin } from "../shared/plugin.ts"

/** The paths of the plugin's pages, under `/p/pages`. */
export const PATHS = {
  list: "/",
  create: "/new",
  page: "/v/:name",
  settings: "/e/:name",
  draft: "/d/:id",
} as const

const to = (path: string): string => pluginRoute(PagesPlugin.id, path)

/** Every page of mine. */
export const listRoute = (): string => to(PATHS.list)

/** A new page: `hand`, joined by hand from a template and a script I have. */
export const createRoute = (hand = false): string => to(`${PATHS.create}${hand ? "?by=hand" : ""}`)

/** The page `name`, open, on `target` when it is given one. */
export const pageRoute = (name: string, target?: TargetRef): string =>
  to(`/v/${name}${target === undefined ? "" : `?on=${encodeURIComponent(targetKey(target))}`}`)

/** What the page `name` joins, by hand. */
export const settingsRoute = (name: string): string => to(`/e/${name}`)

/** The draft `id`; `claude` unfolds Claude beside it. */
export const draftRoute = (id: string, claude = false): string =>
  to(`/d/${id}${claude ? "?claude=1" : ""}`)
