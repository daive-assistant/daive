import type { DeclaredStore, EventKind, NamedSchema, ProjectVariable } from "@daive/sdk/contracts"
import type { Row, RowQuery } from "@daive/sdk/server"
import { Context, type Stream } from "effect"

/**
 * What the catalog reads of the contexts it does not know: the rows of a plugin's store, for a
 * target kind "of the store" (`TargetKind.store`), the stores declared now, for who reads them by
 * whole names, and the kinds of event declared now, for the events of each target kind (those
 * whose `entity` is the kind's whole name), the schemas I wrote and the variables of the project. The app gives it
 * from the store, the events, the schemas and the variables, so that the catalog imports none of them.
 */
export class CatalogSources extends Context.Service<
  CatalogSources,
  {
    /** The rows of `query` in the store of `owner`: at once, then on every change. */
    readonly rows: (owner: string, query: RowQuery) => Stream.Stream<ReadonlyArray<Row>>
    /** The store of each plugin that declares one now: at once, then on every change. */
    readonly stores: Stream.Stream<ReadonlyArray<DeclaredStore>>
    /** Every kind of event declared now: at once, then on every change. */
    readonly eventKinds: Stream.Stream<ReadonlyArray<EventKind>>
    /** The schemas I wrote, by whole names: at once, then on every change. */
    readonly schemas: Stream.Stream<ReadonlyArray<NamedSchema>>
    /** The variables of the project without a problem: at once, then on every change. */
    readonly variables: Stream.Stream<ReadonlyArray<ProjectVariable>>
  }
>()("@daive/core/server/catalog/CatalogSources") {}
