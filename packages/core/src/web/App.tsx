import { Providers } from "./Providers.tsx"
import { Shell } from "./shell/Shell.tsx"

/** The app: its providers around the shell. */
export const App = () => (
  <Providers>
    <Shell />
  </Providers>
)
