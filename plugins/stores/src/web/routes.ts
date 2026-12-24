import { pluginRoute } from "@daive/sdk/web"
import { StoresPlugin } from "../shared/plugin.ts"

/** The paths of the plugin's pages, under `/p/stores`. */
export const PATHS = {
  list: "/",
  create: "/new",
  store: "/s/:store",
  settings: "/s/:store/settings",
  add: "/s/:store/new",
  item: "/s/:store/i/:id",
  edit: "/s/:store/i/:id/edit",
} as const

const to = (path: string): string => pluginRoute(StoresPlugin.id, path)

/** Every store of mine. */
export const listRoute = (): string => to(PATHS.list)
export const createRoute = (): string => to(PATHS.create)
/** The items of a store. */
export const storeRoute = (store: string): string => to(`/s/${store}`)
/** How a store shows, `tab` open. */
export const settingsRoute = (store: string, tab?: string): string =>
  to(`/s/${store}/settings${tab === undefined ? "" : `?tab=${tab}`}`)
export const addRoute = (store: string): string => to(`/s/${store}/new`)
export const itemRoute = (store: string, id: string): string => to(`/s/${store}/i/${id}`)
export const editRoute = (store: string, id: string): string => to(`/s/${store}/i/${id}/edit`)

/** The core's page where I write a schema. */
export const NEW_SCHEMA_ROUTE = "/schemas/new"
