import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import type { ProjectDescriptor } from "../../project/index.ts"
import {
  AppInfo,
  ChildEnvFromProcess,
  type DaiveConfig,
  type Home,
  type HomeFileTooNew,
} from "../platform/index.ts"
import { type KeeperDoor, KeeperProcess } from "../secrets/index.ts"
import { ClaudeCodeSdk } from "../sessions/adapters/ClaudeCodeSdk.ts"
import { NodeCloner, NodeGit, NodePortProbe } from "../workspaces/index.ts"
import { devAdaptersOf } from "./DevReloads.ts"
import type { CorePorts, PlatformServices } from "./ports.ts"

/**
 * The adapters of the real Daive: the Claude Code of this machine, the keeper that
 * the `daive` command started beside this server (`keeper`; `null` for none: no secret at all), git (whose checkouts run the filter drivers of the person's own config, such as git-lfs), plugins
 * imported from their files (renewed when `watched`: a `daive` command watches this server, and
 * asks it to reload them over its channel), the children's environment taken from this process's through its
 * allow-lists, the HTTP client of the platform (`fetch`) for the plugins' remote services, and the
 * mode `production`.
 *
 * The one place the real Claude Code is composed, in a file the real entry (`main.ts`) alone
 * imports (`test/architecture/real-entry.rules.ts`): no index hands it on, so that neither a
 * sandbox, a test nor a plugin can build it by importing the app. The adapter reads `AppInfo`'s
 * mode before it serves, and dies in any other.
 */
export const RealAdapters = (
  config: Pick<DaiveConfig, "port">,
  project: Pick<ProjectDescriptor, "name" | "root" | "plugins">,
  watched: boolean,
  keeper: KeeperDoor | null,
): Layer.Layer<CorePorts, HomeFileTooNew, Home | PlatformServices> =>
  Layer.mergeAll(
    ClaudeCodeSdk.layer,
    keeper === null ? KeeperProcess.none : KeeperProcess.layer(keeper),
    devAdaptersOf(project, watched),
    FetchHttpClient.layer,
  ).pipe(
    Layer.provideMerge(
      AppInfo.layerFrom({
        mode: "production",
        project: { name: project.name, root: project.root },
        port: config.port,
      }),
    ),
    Layer.provideMerge(
      Layer.mergeAll(NodeGit.layerForPerson, NodeCloner.layer, NodePortProbe.layer),
    ),
    Layer.provideMerge(ChildEnvFromProcess),
  )
