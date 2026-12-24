import type * as Sdk from "@daive/sdk/server"
import { Effect } from "effect"
import { undeclaredActionKindProblem, wholeName } from "../domain/registryChecks.ts"
import type { Catalog } from "./Catalog.ts"

/**
 * The SDK's `Catalog` facet of the plugin `owner`: every registration is `owner`'s, named by its
 * local names, and every name it gives the catalog of its own kinds is local too (`publish`,
 * `snapshot`); what it reads of any target is by whole reference, and of any kind by its whole
 * name (`targets`). A kind "of the store" is published by the catalog itself, from the rows
 * `CatalogSources` gives. An action kind is global: `owner` registers only those its manifest
 * declares (`declaredKinds`), and one it did not declare dies, which fails its load.
 */
export const catalogFacetOf = (
  catalog: Catalog["Service"],
  owner: string,
  declaredKinds: ReadonlyArray<string>,
): Sdk.Catalog["Service"] => ({
  registerTargetKind: (kind) => catalog.registerTargetKind(owner, kind),
  registerActionKind: (kind) => {
    const problem = undeclaredActionKindProblem(owner, kind.kind, declaredKinds)
    return problem === null
      ? catalog.registerActionKind(owner, kind)
      : Effect.die(new Error(problem))
  },
  registerOperation: (operation) => catalog.registerOperation(owner, operation),
  registerFunction: (fn) => catalog.registerFunction(owner, fn),
  publish: (kind, entities) => catalog.publish(owner, kind, entities),
  snapshot: (kind, entity) => catalog.snapshotOf(wholeName(owner, kind), entity),
  targets: (kind) => catalog.publishedOf(kind),
  resolve: (ref) => catalog.resolve(ref),
  parse: (text, kind) => catalog.parse(text, kind),
  links: (ref) => catalog.links(ref),
  linkedOf: (kind) => catalog.linkedOf(kind),
  changes: catalog.snapshot,
  readField: (ref, field) => catalog.readField(ref, field),
})
