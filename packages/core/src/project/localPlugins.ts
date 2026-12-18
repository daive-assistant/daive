import { realpathSync } from "node:fs"
import { sep } from "node:path"
import type { LocalPlugin } from "./changes.ts"
import type { ProjectDescriptor } from "./Project.ts"

/** Whether `path` (a real path) lies in an installed package. */
export const isInstalled = (path: string): boolean => path.split(sep).includes("node_modules")

/**
 * The plugins `project` lists that are someone's sources rather than installed, each by its real
 * folder: what a watched server reloads, and what the command watches. Read by the `daive`
 * command and by the server it starts.
 */
export const ownPluginsOf = (
  project: Pick<ProjectDescriptor, "plugins">,
): ReadonlyArray<LocalPlugin> =>
  project.plugins
    .map((plugin) => ({
      id: plugin.id,
      directory: realpathSync(plugin.directory),
      server: plugin.entries.server !== undefined,
    }))
    .filter(({ directory }) => !isInstalled(directory))
