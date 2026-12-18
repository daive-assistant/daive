import type { Text } from "@daive/sdk/i18n"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Badge, ErrorState, PageMarkContext } from "@daive/sdk/ui"
import {
  PluginBoundary,
  pluginPageOf,
  pluginRoute,
  pluginsAtom,
  routeOf,
  useCoreRoutes,
  usePageRoute,
  usePath,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ShellMessages } from "../messages.ts"
import { usePlugins } from "../plugins/PluginsProvider.tsx"
import { PageFrame, PageLoading } from "../shell/PageFrame.tsx"
import { pluginFrameOf, pluginPageFor, routeFor } from "./match.ts"
import { NotFoundPage } from "./NotFoundPage.tsx"

/** The route shown, in the page context: its pattern and its title. */
const RoutePart = ({
  pattern,
  title,
}: {
  readonly pattern: string | null
  readonly title: Text
}) => {
  usePageRoute({ pattern, title: useText()(title) })
  return null
}

const notFound = (
  <PageFrame key="not-found" title={ShellMessages.text("notFoundTitle")}>
    <RoutePart pattern={null} title={ShellMessages.text("notFoundTitle")} />
    <NotFoundPage />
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

/** What an experimental plugin's pages say beside their title, whatever they draw. */
const ExperimentalMark = () => {
  const t = useT(ShellMessages)
  return <Badge>{t("experimental")}</Badge>
}

/**
 * A page of a plugin, `/p/<id>/<rest>`, inside the plugin's boundary (`usePluginScope`): once its
 * web side has loaded; a skeleton while it loads; an error if it could not be, on the server
 * (listed as failed) or here. An experimental plugin's pages say so beside their title
 * (`PageMarkContext`). `rest` is the route under the plugin as written, decoded once by
 * `matchPath`.
 */
const PluginRoute = ({ plugin, rest }: { readonly plugin: string; readonly rest: string }) => {
  const { loaded, pending, broken, read, failed } = usePlugins()
  const plugins = useAtomValue(pluginsAtom)
  const experimental =
    AsyncResult.isSuccess(plugins) &&
    plugins.value.some((one) => one.manifest.id === plugin && one.manifest.experimental === true)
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
    <PageFrame key={pluginFrameOf(plugin, page)} title={page.title} layout={page.layout}>
      <RoutePart pattern={pluginRoute(plugin, page.path)} title={page.title} />
      <PageMarkContext value={experimental ? <ExperimentalMark /> : null}>
        <PluginBoundary plugin={plugin} resetKey={rest}>
          <page.component params={params} />
        </PluginBoundary>
      </PageMarkContext>
    </PageFrame>
  )
}

/**
 * The page of the current route: the first core route that matches, a plugin's page under
 * `/p/<id>`, or Not found. Routes of one `frame` keep their page mounted as I go from one to
 * another with the same parameters.
 */
export const Router = () => {
  const path = routeOf(usePath())
  const routes = useCoreRoutes()
  const found = routeFor(routes, path)
  if (found !== null) {
    const { route, params } = found
    return (
      <PageFrame
        key={`${route.frame ?? route.pattern}:${JSON.stringify(params)}`}
        title={route.title}
        layout={route.layout}
      >
        <RoutePart pattern={route.pattern} title={route.title} />
        <route.page params={params} />
      </PageFrame>
    )
  }
  const plugin = pluginPageOf(path)
  if (plugin !== null) return <PluginRoute plugin={plugin.plugin} rest={plugin.rest} />
  return notFound
}
