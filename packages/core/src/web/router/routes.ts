import type { Text } from "@daive/sdk/i18n"
import type { PageProps } from "@daive/sdk/web"
import { type ComponentType, lazy } from "react"
import { ShellMessages } from "../messages.ts"

/** A page of the core, at `pattern` (`matchPath`'s: `:name` segments, a last `*`). */
export interface CoreRoute {
  readonly pattern: string
  readonly page: ComponentType<PageProps>
  /** The window's title while the page shows, unless the page's own header sets one. */
  readonly title: Text
  readonly layout?: "scroll" | "fill"
}

const HomePage = lazy(() => import("../pages/HomePage.tsx"))
const PluginsPage = lazy(() => import("../pages/PluginsPage.tsx"))

/**
 * Every page of the core. The first that matches wins; a plugin's pages (`/p/<id>/…`) and Not
 * found are the router's.
 */
export const coreRoutes: ReadonlyArray<CoreRoute> = [
  { pattern: "/", page: HomePage, title: ShellMessages.text("pluginsTitle") },
  { pattern: "/plugins", page: PluginsPage, title: ShellMessages.text("pluginsTitle") },
]
