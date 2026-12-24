/**
 * The schemas context: the types I name to use them again in the inputs and outputs of my actions,
 * one file each in the project (`schemas/<name>.json`), the drafts of new ones and their author
 * (Claude). The catalog lists them for every editor (`CatalogSources.schemas`, given by the app).
 */
import { Layer } from "effect"
import { SchemaAuthor } from "./application/SchemaAuthor.ts"
import { SchemaDrafts } from "./application/SchemaDrafts.ts"

export { SCHEMA_REFERENCE, SchemaAuthor, schemaInstructions } from "./application/SchemaAuthor.ts"
export { SchemaDrafts } from "./application/SchemaDrafts.ts"
export { SchemaStore } from "./application/SchemaStore.ts"
export { schemaRoute } from "./domain/entry.ts"
export { SchemaHandlers } from "./rpc/handlers.ts"

/**
 * The drafts and the author. Needs `SchemaStore` (built under the catalog, which lists what it
 * holds), the `Catalog`, the `ToolRegistry` and the SDK's `Sessions`, given by the app.
 */
export const SchemaEditingLive = SchemaAuthor.layer.pipe(Layer.provideMerge(SchemaDrafts.layer))
