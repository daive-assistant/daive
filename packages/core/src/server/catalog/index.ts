/**
 * The catalog context: the registries of target kinds, action kinds, operations and functions,
 * scoped to the plugin that registers them and named by its local names; target snapshots, lookups
 * and reads; the link index; the session tools derived from operations; the server side of the
 * planner. It knows neither the store nor the events: the app gives it what it reads of them
 * (`CatalogSources`).
 */
import { Layer } from "effect"
import { Catalog } from "./application/Catalog.ts"
import { CoreTargetKinds } from "./application/CoreTargetKinds.ts"
import { Links } from "./application/Links.ts"
import { Operations } from "./application/Operations.ts"
import { Planner } from "./application/Planner.ts"

export {
  Catalog,
  type Followed,
  type PublishedKind,
  READ_TIMEOUT,
  sessionToolsOf,
} from "./application/Catalog.ts"
export {
  CoreTargetKinds,
  WORKTREES_POLL,
  type WorktreeTarget,
  worktreeHref,
} from "./application/CoreTargetKinds.ts"
export { catalogFacetOf } from "./application/catalogFacet.ts"
export { Links } from "./application/Links.ts"
export {
  type AnyOperation,
  derivedTool,
  isWrite,
  OPERATION_TIMEOUT,
  type OperationDeps,
  Operations,
  outputTrust,
  type PreparedCall,
  parametersOf,
  parametersOfInputs,
  prepareCall,
  previewOf,
  producedBy,
  type RunFacts,
  type RunsHook,
  runCall,
  type TargetChoice,
  takesTarget,
} from "./application/Operations.ts"
export { Planner, type Prepared, READ_ROUNDS } from "./application/Planner.ts"
export { type ProducedBy, type PublishedTarget, worktreeRef } from "./domain/linkIndex.ts"
export {
  CORE_OWNER,
  declaredActionKindsProblem,
  LOCAL_NAME,
  relationAllowed,
  wholeName,
} from "./domain/registryChecks.ts"
export { CatalogSources } from "./ports/CatalogSources.ts"
export { CatalogHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context, with the core's `workspace` and `worktree` target kinds registered
 * and published. Needs the `CatalogSources` port (given by the app from the store and the events),
 * the workspaces' `Workspaces` and `Worktrees`, and the sessions' `ToolRegistry`.
 */
export const CatalogLive = Layer.merge(Planner.layer, CoreTargetKinds).pipe(
  Layer.provideMerge(Catalog.layer),
  Layer.provideMerge(Layer.mergeAll(Links.layer, Operations.layer)),
)
