import { I18nProvider } from "@daive/sdk/i18n/react"
import { TooltipProvider } from "@daive/sdk/ui"
import type { ReactNode } from "react"
import { registry } from "./catalogs.ts"
import { PluginsProvider } from "./plugins/PluginsProvider.tsx"

/**
 * Everything the pages read from above: the catalogs (the core's, the UI's, the shell's, and each
 * running plugin's as it loads), tooltips, and the plugins' web sides. The atom registry is above,
 * in `main.tsx`.
 */
export const Providers = ({ children }: { readonly children: ReactNode }) => (
  <I18nProvider language="en" registry={registry}>
    <TooltipProvider>
      <PluginsProvider>{children}</PluginsProvider>
    </TooltipProvider>
  </I18nProvider>
)
