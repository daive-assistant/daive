import type { PageContext } from "@daive/sdk/contracts"
import { pluginRoute, readPageContext, useCoreRoutes, useSlots } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useRef } from "react"
import { appInfoAtom } from "../shell/appInfo.ts"

/** What a sandbox lets a test read of the window, `window.__daive`. */
interface SandboxReaders {
  /** The page context now, as `readPageContext` gives it. */
  readonly pageContext: () => PageContext
  /** Every route pattern of the app: the core's, then each loaded plugin's pages. */
  readonly routes: () => ReadonlyArray<string>
}

declare global {
  interface Window {
    __daive?: SandboxReaders
  }
}

/**
 * In sandbox mode only, `window.__daive`: the page context and the routes, for a test that visits
 * every route and checks each page describes itself. Nothing is shown, and the real Daive never
 * has it. Renders nothing.
 */
export const SandboxReaders = () => {
  const info = useAtomValue(appInfoAtom)
  const sandbox = AsyncResult.isSuccess(info) && info.value.mode === "sandbox"
  const core = useCoreRoutes()
  const { pages } = useSlots()
  const routes = useRef<ReadonlyArray<string>>([])
  routes.current = [
    ...core.map((route) => route.pattern),
    ...pages.map(({ plugin, value }) => pluginRoute(plugin, value.path)),
  ]
  useEffect(() => {
    if (!sandbox) return
    window.__daive = { pageContext: readPageContext, routes: () => routes.current }
    return () => {
      delete window.__daive
    }
  }, [sandbox])
  return null
}
