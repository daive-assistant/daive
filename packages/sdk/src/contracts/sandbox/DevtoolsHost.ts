import type { Preferences } from "../settings/Settings.ts"

/**
 * What the web shell hands the sandbox's Devtools, which it mounts when the interface was built
 * with them (`@daive/sandbox/web`, whose default export is a component of these props): the theme
 * it shows.
 */
export interface DevtoolsHost {
  readonly theme: Preferences["theme"]
}
