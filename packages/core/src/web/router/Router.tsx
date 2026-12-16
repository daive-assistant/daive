import { useT } from "@daive/sdk/i18n/react"
import { ErrorState } from "@daive/sdk/ui"
import { PluginScopeContext, pluginPageOf, pluginScopeOf, routeOf, usePath } from "@daive/sdk/web"
import { useMemo } from "react"
import { ShellMessages } from "../messages.ts"
import { usePlugins } from "../plugins/PluginsProvider.tsx"
import { NotFound, PageFrame, PageLoading } from "../shell/PageFrame.tsx"
import { pluginPageFor, routeFor } from "./match.ts"
import { coreRoutes } from "./routes.ts"

const notFound = (
  <PageFrame key="not-found" title={ShellMessages.text("notFoundTitle")}>
    <NotFound />
  </PageFrame>
)

const PluginNotLoaded = () => {
  const t = useT(ShellMessages)
  return (
    <div className="px-5 pt-8 sm:px-8 lg:px-12">
      <ErrorState size="page" title={t("pluginNotLoaded")} message={t("pluginNotLoadedHelp")} />
    </div>
  )
}

/**
 * A page of a plugin, `/p/<id>/<rest>`, inside the plugin's scope (`usePluginScope`): once its
 * web side has loaded; a skeleton while it loads; an error if it could not be, on the server
 * (listed as failed) or here. `rest` is the
 * route under the plugin as written, decoded once by `matchPath`.
 */
const PluginRoute = ({ plugin, rest }: { readonly plugin: string; readonly rest: string }) => {
  const { loaded, pending, broken, read, failed } = usePlugins()
  const scope = useMemo(() => pluginScopeOf(plugin), [plugin])
  if (broken.has(plugin) || failed.has(plugin)) {
    return (
      <PageFrame key={`${plugin}:broken`} title={ShellMessages.text("pluginNotLoaded")}>
        <PluginNotLoaded />
      </PageFrame>
    )
  }
  if (!read || pending.has(plugin)) return <PageLoading />
  const found = pluginPageFor(loaded, plugin, rest)
  if (found === null) return notFound
  const { page, params } = found
  return (
    <PageFrame key={`${plugin}:${page.path}:${rest}`} title={page.title} layout={page.layout}>
      <PluginScopeContext value={scope}>
        <page.component params={params} />
      </PluginScopeContext>
    </PageFrame>
  )
}

/** The page of the current route: a core route, a plugin's page under `/p/<id>`, or Not found. */
export const Router = () => {
  const path = routeOf(usePath())
  const found = routeFor(coreRoutes, path)
  if (found !== null) {
    const { route, params } = found
    return (
      <PageFrame
        key={`${route.pattern}:${JSON.stringify(params)}`}
        title={route.title}
        layout={route.layout}
      >
        <route.page params={params} />
      </PageFrame>
    )
  }
  const plugin = pluginPageOf(path)
  if (plugin !== null) return <PluginRoute plugin={plugin.plugin} rest={plugin.rest} />
  return notFound
}
