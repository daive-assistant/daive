import { NodeServices } from "@effect/platform-node"
import { Cause, Effect, Exit } from "effect"
import { loadProject as load, type ProjectDescriptor } from "./project/index.ts"

/**
 * The project at `root` (the folder that holds its `daive.config.ts`), each of its plugins read
 * from where it lies, for a program not written with Effect (a launcher, a build script). Rejects
 * with the `ProjectRefused` itself, whose message says what to fix.
 *
 * Node keeps the config it imported: a second call for the same root in one process gives the
 * config as it was first read.
 */
export const loadProject = async (root: string): Promise<ProjectDescriptor> => {
  const exit = await Effect.runPromiseExit(load(root).pipe(Effect.provide(NodeServices.layer)))
  if (Exit.isSuccess(exit)) return exit.value
  throw Cause.squash(exit.cause)
}
