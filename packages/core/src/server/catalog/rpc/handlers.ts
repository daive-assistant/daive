import { CatalogRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Catalog } from "../application/Catalog.ts"

/** `CatalogRpcs`: each handler hands over to `Catalog`. */
export const CatalogHandlers = CatalogRpcs.toLayer(
  Effect.gen(function* () {
    const catalog = yield* Catalog
    return CatalogRpcs.of({
      WatchCatalog: () => catalog.snapshot,
      ListTargets: ({ refs }) => catalog.lookup(refs),
      WatchTargets: ({ refs }) => catalog.watchTargets(refs),
      ListParsedTargets: ({ text }) => catalog.parse(text),
      ListRelationItems: ({ kind, search }) => catalog.relationItems(kind, search),
      WatchRelationItems: ({ refs }) => catalog.watchRelations(refs),
      ListLaunchReads: ({ reads }) => catalog.reads(reads),
      WatchRelatedTargets: ({ workspace }) => catalog.related(workspace),
      ListLinks: ({ target }) => catalog.linked(target),
    })
  }),
)
