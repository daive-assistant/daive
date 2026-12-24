import { RelationControl } from "@daive/sdk/ui"
import { CoreRoutesContext, PageContextProvider, RelationPicker } from "@daive/sdk/web"
import { type ReactNode, useEffect } from "react"
import { HostProvider } from "../host/HostProvider.tsx"
import { SandboxReaders } from "../pageContext/SandboxReaders.tsx"
import { PluginsProvider } from "../plugins/PluginsProvider.tsx"
import { coreRoutes } from "../router/routes.ts"
import { listenToShortcuts } from "../shortcuts/registry.ts"
import { ThemeSync } from "../theme/ThemeSync.tsx"

/**
 * Everything the pages read from above: the theme, the registry of the page context (and, in
 * sandbox mode, its reader for the tests), the core routes, the plugins' contributions (their
 * catalogs registered as each loads) and the host's widgets. They call the server, so they are
 * inside the gate (`App`), under the catalogs and the tooltips. The atom registry is above, in
 * `main.tsx`.
 */
export const Providers = ({ children }: { readonly children: ReactNode }) => {
  useEffect(listenToShortcuts, [])
  return (
    <>
      <ThemeSync />
      <PageContextProvider>
        <CoreRoutesContext value={coreRoutes}>
          <PluginsProvider>
            <HostProvider>
              <SandboxReaders />
              <RelationControl value={RelationPicker}>{children}</RelationControl>
            </HostProvider>
          </PluginsProvider>
        </CoreRoutesContext>
      </PageContextProvider>
    </>
  )
}
