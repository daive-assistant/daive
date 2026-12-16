import { Context, type Effect, type Stream } from "effect"
import type { Refused, Workspace, WorkspaceGit } from "../contracts/index.ts"

/** The workspaces of this Daive, read-only for plugins. */
export class Workspaces extends Context.Service<
  Workspaces,
  {
    readonly list: Effect.Effect<ReadonlyArray<Workspace>>
    readonly changes: Stream.Stream<ReadonlyArray<Workspace>>
    readonly get: (id: string) => Effect.Effect<Workspace, Refused>
    readonly git: (id: string) => Effect.Effect<WorkspaceGit, Refused>
  }
>()("@daive/sdk/server/Workspaces") {}
