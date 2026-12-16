import type { ChildEnv } from "@daive/sdk/server"
import type { FileSystem, Path } from "effect"
import type { HttpClient } from "effect/http"
import type { ChildProcessSpawner } from "effect/process"
import type { AppInfo } from "../platform/index.ts"
import type { PluginLoader } from "../plugins/index.ts"
import type { ClaudeCode } from "../sessions/index.ts"
import type { Vault } from "../settings/index.ts"
import type { GitRunner } from "../workspaces/index.ts"

/**
 * What the core needs from outside itself: the adapters a composition root chooses.
 * `RealAdapters` composes the real ones for `main.ts`, `isolatedApp` those of the sandbox and the
 * tests. The `HttpClient` is the one the plugins reach their remote services through.
 */
export type CorePorts =
  | ChildEnv
  | PluginLoader
  | AppInfo
  | ClaudeCode
  | Vault
  | GitRunner
  | HttpClient.HttpClient

/** What the platform of Node gives every composition root. */
export type PlatformServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
