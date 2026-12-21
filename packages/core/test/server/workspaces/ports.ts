import { Effect, Layer } from "effect"
import {
  AppInfo,
  ChildEnvIsolated,
  Confinement,
  ShellCommands,
} from "../../../src/server/platform/index.ts"
import {
  BusyCheckouts,
  type Cloner,
  GitRunner,
  NodeCloner,
  NodeGit,
  NodePortProbe,
  PortProbe,
} from "../../../src/server/workspaces/index.ts"

type Run = (typeof GitRunner)["Service"]["run"]

/** What a test may change of the ports. */
export interface PortsOptions {
  /** Whether a session or a run but `exceptRun` works in `path` now; none by default. */
  readonly busy?: (path: string, exceptRun: string | null) => boolean
  /** Whether a session but `except` is held in `path`; none by default. */
  readonly held?: (path: string, except: string | null) => boolean
  /** What stands between the callers and git (to make a read fail, as a busy machine would). */
  readonly around?: (run: Run) => Run
  /** What clones a worktree's folders; the real one (`NodeCloner`) by default. */
  readonly cloner?: Layer.Layer<Cloner>
  /** The ports something answers on (the others are silent); the real probe by default. */
  readonly answering?: (port: number) => boolean
}

/**
 * The ports the workspaces context needs, for a test that builds contexts without `makeApp`: real
 * git with an environment that knows nothing of the machine (`<directory>/user-home`), no folder
 * busy nor held unless `options` say so, no bound on paths (`Confinement.none`), the real port
 * probe, the shell of a worktree's setup, and an `AppInfo` of mode `test`.
 */
export const WorkspacePortsAt = (directory: string, options: PortsOptions = {}) => {
  const busy = options.busy ?? (() => false)
  const held = options.held ?? (() => false)
  const around = options.around ?? ((run: Run) => run)
  const answering = options.answering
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
        busy: (path, exceptRun = null) => Effect.succeed(busy(path, exceptRun)),
        held: (path, except) => Effect.succeed(held(path, except)),
      }),
    ),
    Confinement.none,
    // A worktree's setup runs in a shell that knows nothing of the machine.
    ShellCommands.layer,
    options.cloner ?? NodeCloner.layer,
    answering === undefined
      ? NodePortProbe.layer
      : Layer.succeed(
          PortProbe,
          PortProbe.of({
            answering: (ports) => Effect.succeed(ports.filter((port) => answering(port))),
          }),
        ),
    Layer.succeed(
      AppInfo,
      AppInfo.of({
        mode: "test",
        version: "test",
        project: { name: "test", root: directory },
        home: directory,
        port: null,
        startedAt: 0,
      }),
    ),
  ).pipe(Layer.provideMerge(ChildEnvIsolated(directory)))
}
