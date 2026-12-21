import { Context, type Effect } from "effect"

/**
 * Which ports of this machine something answers on, so that a worktree is given ports nothing
 * holds, and its line says which of its own answer. The real adapter is `NodePortProbe`.
 */
export class PortProbe extends Context.Service<
  PortProbe,
  {
    /** Of `ports`, those something answers on now (on `127.0.0.1` or `::1`), in their order. */
    readonly answering: (ports: ReadonlyArray<number>) => Effect.Effect<ReadonlyArray<number>>
  }
>()("@daive/core/server/workspaces/PortProbe") {}
