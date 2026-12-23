import { Effect, Layer } from "effect"
import { SchemaStore } from "../schemas/index.ts"
import { SchemasNow } from "../variables/index.ts"

/** The `SchemasNow` of the variables: the schemas I wrote. */
export const SchemasNowLive = Layer.effect(
  SchemasNow,
  Effect.map(SchemaStore, (schemas) => SchemasNow.of({ changes: schemas.named })),
)
