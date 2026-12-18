import { type CoreRoute, type LoadedPlugin, matchPath, type PluginPage } from "@daive/sdk/web"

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

/** What keeps a page of the plugin `id` mounted: its `frame`, or its own path. */
export const pluginFrameOf = (id: string, page: PluginPage): string =>
  `${id}:${page.frame === undefined ? page.path : `frame:${page.frame}`}`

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
