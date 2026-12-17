import { CrashBoundary } from "./errors/CrashBoundary.tsx"
import { Providers } from "./providers/Providers.tsx"
import { AccessGate } from "./shell/AccessGate.tsx"
import { Shell } from "./shell/Shell.tsx"

/**
 * The app: its providers around the shell, which shows its own crash instead of a blank page, once
 * the server let the page in (`AccessGate`).
 */
export const App = () => (
  <Providers>
    <CrashBoundary>
      <AccessGate>
        <Shell />
      </AccessGate>
    </CrashBoundary>
  </Providers>
)
