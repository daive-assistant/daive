import type { Preferences } from "../settings/Settings.ts"

/**
 * What the web shell hands the sandbox's Devtools, which it mounts when the interface was built
 * with them (`@daive/sandbox/web`, whose default export is a component of these props): once for
 * their button in the rail on the right, once for their panel beside the page while it is open.
 */
export interface DevtoolsHost {
  /** The theme it shows. */
  readonly theme: Preferences["theme"]
  readonly part: "button" | "panel"
  readonly open: boolean
  /** Unfolds the panel, or folds it. */
  readonly onToggle: () => void
}
