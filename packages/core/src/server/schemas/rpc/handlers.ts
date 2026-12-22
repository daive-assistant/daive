import { SchemaRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { SchemaAuthor } from "../application/SchemaAuthor.ts"
import { SchemaDrafts } from "../application/SchemaDrafts.ts"
import { SchemaStore } from "../application/SchemaStore.ts"

/** `SchemaRpcs`: each handler hands over to its service. */
export const SchemaHandlers = SchemaRpcs.toLayer(
  Effect.gen(function* () {
    const store = yield* SchemaStore
    const drafts = yield* SchemaDrafts
    const author = yield* SchemaAuthor
    return {
      WatchSchemas: () => store.entries,
      SaveSchema: ({ document, previous, base }) => author.save(document, previous, base),
      DeleteSchema: ({ name }) => store.remove(name),
      WatchSchemaDrafts: () => drafts.changes,
      CreateSchemaDraft: (input) => drafts.create(input),
      WatchSchemaDraft: ({ id }) => drafts.watch(id),
      WriteSchemaDraft: ({ id, document, base }) => drafts.write(id, document, base),
      DiscardSchemaDraft: ({ id }) => drafts.discard(id),
      PromoteSchemaDraft: ({ id, document }) => drafts.promote(id, document),
      OpenSchemaAuthor: (input) => author.open(input),
    }
  }),
)
