import { I18nProvider } from "@daive/sdk/i18n/react"
import { TooltipProvider } from "@daive/sdk/ui"
import { CoreRoutesContext, PageContextProvider } from "@daive/sdk/web"
import { type ReactNode, useEffect } from "react"
import { registry } from "../catalogs.ts"
import { HostProvider } from "../host/HostProvider.tsx"
import { SandboxReaders } from "../pageContext/SandboxReaders.tsx"
import { PluginsProvider } from "../plugins/PluginsProvider.tsx"
import { coreRoutes } from "../router/routes.ts"
import { listenToShortcuts } from "../shortcuts/registry.ts"
import { ThemeSync } from "../theme/ThemeSync.tsx"

/**
 * Everything the pages read from above: the catalogs (the core's, the UI's, the SDK's, the
 * shell's and the features', and each running plugin's as it loads), the theme, tooltips, the
 * registry of the page context (and, in sandbox mode, its reader for the tests), the core routes,
 * the plugins' contributions and the host's widgets. The atom registry is above, in `main.tsx`.
 */
export const Providers = ({ children }: { readonly children: ReactNode }) => {
  useEffect(listenToShortcuts, [])
  return (
    <I18nProvider language="en" registry={registry}>
      <ThemeSync />
      <TooltipProvider>
        <PageContextProvider>
          <CoreRoutesContext value={coreRoutes}>
            <PluginsProvider>
              <HostProvider>
                <SandboxReaders />
                {children}
              </HostProvider>
            </PluginsProvider>
          </CoreRoutesContext>
        </PageContextProvider>
      </TooltipProvider>
    </I18nProvider>
  )
}
