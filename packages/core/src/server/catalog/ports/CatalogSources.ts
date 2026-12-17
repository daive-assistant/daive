import type { DeclaredStore, EventKind } from "@daive/sdk/contracts"
import type { Row, RowQuery } from "@daive/sdk/server"
import { Context, type Stream } from "effect"

/**
 * What the catalog reads of the contexts it does not know: the rows of a plugin's store, for a
 * target kind "of the store" (`TargetKind.store`), the stores declared now, for who reads them by
 * whole names, and the kinds of event declared now, for the events of each target kind (those
 * whose `entity` is the kind's whole name). The app gives it
 * from the store and the events, so that the catalog imports neither.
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
  }
>()("@daive/core/server/catalog/CatalogSources") {}
