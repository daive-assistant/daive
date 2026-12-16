import { matchPath, type PluginPage } from "@daive/sdk/web"
import type { LoadedPlugin } from "../plugins/loaded.ts"
import type { CoreRoute } from "./routes.ts"

type Params = Readonly<Record<string, string>>

/** The first route of `routes` that `path` matches, with its parameters. */
export const routeFor = (
  routes: ReadonlyArray<CoreRoute>,
  path: string,
): { readonly route: CoreRoute; readonly params: Params } | null => {
  for (const route of routes) {
    const params = matchPath(route.pattern, path)
    if (params !== null) return { route, params }
  }
  return null
}

/**
 * The page of the plugin `id` whose path matches `rest`, the route under `/p/<id>` as written
 * (`pluginPageOf`), with its parameters: the first of its pages that matches. `null` when the
 * plugin is not loaded or has no such page.
 */
export const pluginPageFor = (
  plugins: ReadonlyArray<LoadedPlugin>,
  id: string,
  rest: string,
): { readonly page: PluginPage; readonly params: Params } | null => {
  const plugin = plugins.find((one) => one.id === id)
  for (const page of plugin?.web.pages ?? []) {
    const params = matchPath(page.path, rest)
    if (params !== null) return { page, params }
  }
  return null
}
