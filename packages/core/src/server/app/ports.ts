import type { ChildEnv } from "@daive/sdk/server"
import type { FileSystem, Path } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import type { AppInfo } from "../platform/index.ts"
import type { PluginLoader } from "../plugins/index.ts"

/**
 * What the core needs from outside itself: the adapters a composition root chooses. `main.ts`
 * composes the real ones, `isolatedApp` those of the sandbox and the tests.
 */
export type CorePorts = ChildEnv | PluginLoader | AppInfo

/** What the platform of Node gives every composition root. */
export type PlatformServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
