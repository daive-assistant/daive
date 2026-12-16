import { Effect, Layer } from "effect"
import { ChildEnvIsolated } from "../../../src/server/platform/index.ts"
import { BusyCheckouts, NodeGit } from "../../../src/server/workspaces/index.ts"

/**
 * The ports the workspaces context needs, for a test that builds contexts without `makeApp`: real
 * git with an environment that knows nothing of the machine (`<directory>/user-home`), and no
 * folder busy unless `busy` says so.
 */
export const WorkspacePortsAt = (
  directory: string,
  busy: (path: string) => boolean = () => false,
) =>
  Layer.mergeAll(
    NodeGit.layer,
    Layer.succeed(BusyCheckouts, BusyCheckouts.of({ busy: (path) => Effect.succeed(busy(path)) })),
  ).pipe(Layer.provideMerge(ChildEnvIsolated(directory)))
