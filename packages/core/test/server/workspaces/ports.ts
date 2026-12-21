import { Effect, Layer } from "effect"
import { ChildEnvIsolated, Confinement } from "../../../src/server/platform/index.ts"
import {
  BusyCheckouts,
  type Cloner,
  GitRunner,
  NodeCloner,
  NodeGit,
} from "../../../src/server/workspaces/index.ts"

type Run = (typeof GitRunner)["Service"]["run"]

/** What a test may change of the ports. */
export interface PortsOptions {
  /** Whether a session works in `path` now; none by default. */
  readonly busy?: (path: string) => boolean
  /** Whether a session but `except` is held in `path`; none by default. */
  readonly held?: (path: string, except: string | null) => boolean
  /** What stands between the callers and git (to make a read fail, as a busy machine would). */
  readonly around?: (run: Run) => Run
  /** What clones a worktree's folders; the real one (`NodeCloner`) by default. */
  readonly cloner?: Layer.Layer<Cloner>
}

/**
 * The ports the workspaces context needs, for a test that builds contexts without `makeApp`: real
 * git with an environment that knows nothing of the machine (`<directory>/user-home`), no folder
 * busy nor held unless `options` say so, and no bound on paths (`Confinement.none`).
 */
export const WorkspacePortsAt = (directory: string, options: PortsOptions = {}) => {
  const busy = options.busy ?? (() => false)
  const held = options.held ?? (() => false)
  const around = options.around ?? ((run: Run) => run)
  return Layer.mergeAll(
    Layer.effect(
      GitRunner,
      Effect.gen(function* () {
        const inner = yield* GitRunner
        return GitRunner.of({ run: around(inner.run) })
      }),
    ).pipe(Layer.provide(NodeGit.layer)),
    Layer.succeed(
      BusyCheckouts,
      BusyCheckouts.of({
        busy: (path) => Effect.succeed(busy(path)),
        held: (path, except) => Effect.succeed(held(path, except)),
      }),
    ),
    Confinement.none,
    options.cloner ?? NodeCloner.layer,
  ).pipe(Layer.provideMerge(ChildEnvIsolated(directory)))
}
