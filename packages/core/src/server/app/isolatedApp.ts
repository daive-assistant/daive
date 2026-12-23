import { Layer, type Redacted } from "effect"
import { FetchHttpClient, type HttpRouter } from "effect/http"
import { bridgesOf, type ProjectDescriptor } from "../../project/index.ts"
import type { DevChannel } from "../platform/index.ts"
import {
  AppInfo,
  ChildEnvIsolated,
  Home,
  type HomeFileTooNew,
  type IsolatedCli,
  makeAccessToken,
} from "../platform/index.ts"
import type { PluginLoader } from "../plugins/index.ts"
import { TheatreKeeper } from "../secrets/index.ts"
import { ScriptedClaudeCode, ScriptedHub, type ScriptedOptions } from "../sessions/index.ts"
import { NodeCloner, NodeGit, NodePortProbe } from "../workspaces/index.ts"
import { devAdaptersOf } from "./DevReloads.ts"
import { type CoreServices, makeApp } from "./makeApp.ts"
import type { PlatformServices } from "./ports.ts"

export interface IsolatedAppOptions {
  /** The folder of its home, made when missing. */
  readonly home: string
  /** Whether this process holds the home alone (`Home.exclusive`): a sandbox does, a test not. */
  readonly exclusive?: boolean
  readonly mode: "sandbox" | "test"
  /** The project it runs: its name and folder, as `ListAppInfo` says them, and its plugins. */
  readonly project: ProjectDescriptor
  /**
   * Its access token (`AccessToken`): the one its launcher made, or the test's; a new one when
   * missing.
   */
  readonly access?: Redacted.Redacted<string>
  /** The port it listens on, as `ListAppInfo` says it; `null` (the default) when chosen later. */
  readonly port?: number | null
  /** The port its interface is served on by another server (Vite), whose pages may call it. */
  readonly webPort?: number | null
  /**
   * Its Claude Code, scripted: the hub it shares with the caller (cues, what plays next, what was
   * opened), its pace and the conversations beside the core's. A hub of its own at pace 0 without.
   */
  readonly scripted?: ScriptedOptions
  /**
   * Where its fake secrets are kept: the vault file of its home (`file`, the default, as the
   * sandbox keeps them), or memory only (`memory`, for tests).
   */
  readonly vault?: "file" | "memory"
  /** The port the vault's own page is served on; none without. */
  readonly vaultPort?: number | null
  /**
   * How its plugins are imported, and whether a `daive` command watches it (`DevChannel`), both
   * given by its caller: a sandbox under `--watch` composes `devAdaptersOf(project, true)`; a test
   * its own loader and channel. Without, each file is imported once and nothing watches: never
   * chosen by `process.send`, which a test's process may have.
   */
  readonly reloading?: Layer.Layer<PluginLoader | DevChannel>
  /**
   * Fake programs its children find by name on their isolated `PATH` (`<home>/bin`): those of the
   * sandbox entries of its plugins, or of a test. None without.
   */
  readonly clis?: ReadonlyArray<IsolatedCli>
  /** Routes only this composition root serves, as `makeApp` takes them. */
  readonly extraRoutes?: Layer.Layer<
    never,
    never,
    HttpRouter.HttpRouter | CoreServices | PlatformServices
  >
}

/**
 * The real app (`makeApp`) on adapters that know nothing of the person: a home of its own,
 * children with an isolated environment (`ChildEnvIsolated`, with its fake programs), a scripted Claude Code, git, a vault of
 * fakes in this process (`TheatreKeeper`), plugins imported from their files, and the HTTP client of the platform (`fetch`): a
 * plugin's remote service is whatever its settings point at, a fake of the sandbox here. What the
 * sandbox and the tests serve; never the real Claude Code, which only `RealAdapters` composes, for
 * `main.ts`.
 */
export const isolatedApp = (
  options: IsolatedAppOptions,
): Layer.Layer<CoreServices, HomeFileTooNew, HttpRouter.HttpRouter | PlatformServices> =>
  makeApp({
    home: options.exclusive === true ? Home.exclusive(options.home) : Home.layerAt(options.home),
    adapters: Layer.mergeAll(
      ScriptedClaudeCode.layer(options.scripted ?? { hub: new ScriptedHub(), pace: 0 }),
      TheatreKeeper.layer({
        home: options.vault === "memory" ? null : options.home,
        bridges: bridgesOf(options.project.plugins),
        port: options.vaultPort ?? null,
      }),
      options.reloading ?? devAdaptersOf(options.project, false),
      FetchHttpClient.layer,
      AppInfo.layerFrom({
        mode: options.mode,
        project: { name: options.project.name, root: options.project.root },
        port: options.port ?? null,
      }),
    ).pipe(
      Layer.provideMerge(Layer.mergeAll(NodeGit.layer, NodeCloner.layer, NodePortProbe.layer)),
      Layer.provideMerge(ChildEnvIsolated(options.home, options.clis ?? [])),
    ),
    plugins: options.project.plugins,
    access: options.access ?? makeAccessToken(),
    ...(options.extraRoutes === undefined ? {} : { extraRoutes: options.extraRoutes }),
    webPort: options.webPort ?? null,
  })
