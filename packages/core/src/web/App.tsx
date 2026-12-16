import { CrashBoundary } from "./errors/CrashBoundary.tsx"
import { Providers } from "./providers/Providers.tsx"
import { Shell } from "./shell/Shell.tsx"

/** The app: its providers around the shell, which shows its own crash instead of a blank page. */
export const App = () => (
  <Providers>
    <CrashBoundary>
      <Shell />
    </CrashBoundary>
  </Providers>
)
