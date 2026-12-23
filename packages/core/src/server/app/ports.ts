import type { ChildEnv } from "@daive/sdk/server"
import type { FileSystem, Path } from "effect"
import type { HttpClient } from "effect/http"
import type { ChildProcessSpawner } from "effect/process"
import type { AppInfo, DevChannel } from "../platform/index.ts"
import type { PluginLoader } from "../plugins/index.ts"
import type { Keeper } from "../secrets/index.ts"
import type { ClaudeCode } from "../sessions/index.ts"
import type { Cloner, GitRunner, PortProbe } from "../workspaces/index.ts"

/**
 * What the core needs from outside itself: the adapters a composition root chooses.
 * `RealAdapters` composes the real ones for `main.ts`, `isolatedApp` those of the sandbox and the
 * tests. The `HttpClient` is the one the plugins reach their remote services through. The plugin
 * loader and the `DevChannel` go together: a server a `daive` command watches can renew its
 * plugins and is asked to; any other cannot, and nothing asks it.
 */
export type CorePorts =
  | ChildEnv
  | PluginLoader
  | DevChannel
  | AppInfo
  | ClaudeCode
  | Keeper
  | GitRunner
  | Cloner
  | PortProbe
  | HttpClient.HttpClient

/** What the platform of Node gives every composition root. */
export type PlatformServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
