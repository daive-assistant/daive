import { Layer } from "effect"
import type { HttpRouter } from "effect/http"
import type { ProjectDescriptor } from "../../project/index.ts"
import { AppInfo, ChildEnvIsolated, Home } from "../platform/index.ts"
import { DynamicImportLoader } from "../plugins/index.ts"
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
  /** The port it listens on, as `ListAppInfo` says it; `null` (the default) when chosen later. */
  readonly port?: number | null
  /** The port its interface is served on by another server (Vite), whose pages may call it. */
  readonly webPort?: number | null
  /** Routes only this composition root serves, as `makeApp` takes them. */
  readonly extraRoutes?: Layer.Layer<
    never,
    never,
    HttpRouter.HttpRouter | CoreServices | PlatformServices
  >
}

/**
 * The real app (`makeApp`) on adapters that know nothing of the person: a home of its own,
 * children with an isolated environment (`ChildEnvIsolated`), plugins imported from their files.
 * What the sandbox and the tests serve; `main.ts` composes the real adapters itself.
 */
export const isolatedApp = (
  options: IsolatedAppOptions,
): Layer.Layer<CoreServices, never, HttpRouter.HttpRouter | PlatformServices> =>
  makeApp({
    home: options.exclusive === true ? Home.exclusive(options.home) : Home.layerAt(options.home),
    adapters: Layer.mergeAll(
      DynamicImportLoader.layer,
      ChildEnvIsolated(options.home),
      AppInfo.layerFrom({
        mode: options.mode,
        project: { name: options.project.name, root: options.project.root },
        port: options.port ?? null,
      }),
    ),
    plugins: options.project.plugins,
    ...(options.extraRoutes === undefined ? {} : { extraRoutes: options.extraRoutes }),
    webPort: options.webPort ?? null,
  })
