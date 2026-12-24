import { I18nProvider } from "@daive/sdk/i18n/react"
import { TooltipProvider } from "@daive/sdk/ui"
import { registry } from "./catalogs.ts"
import { CrashBoundary } from "./errors/CrashBoundary.tsx"
import { Providers } from "./providers/Providers.tsx"
import { AccessGate } from "./shell/AccessGate.tsx"
import { Shell } from "./shell/Shell.tsx"

/**
 * The app: its sentences and its tooltips, then its own crash shown instead of a blank page, then
 * the gate (`AccessGate`), and only inside it what calls the server: the providers and the shell.
 * So a page the server did not let in opens no socket.
 */
export const App = () => (
  <I18nProvider language="en" registry={registry}>
    <TooltipProvider>
      <CrashBoundary>
        <AccessGate>
          <Providers>
            <Shell />
          </Providers>
        </AccessGate>
      </CrashBoundary>
    </TooltipProvider>
  </I18nProvider>
)
