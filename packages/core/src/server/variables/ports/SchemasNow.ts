import type { NamedSchema } from "@daive/sdk/contracts"
import { Context, type Stream } from "effect"

/**
 * The schemas of the project, at once and on every change: what the type of a variable follows. Its
 * adapter is in `app/`: the variables know nothing of where schemas are kept.
 */
export class SchemasNow extends Context.Service<
  SchemasNow,
  { readonly changes: Stream.Stream<ReadonlyArray<NamedSchema>> }
>()("@daive/core/server/variables/SchemasNow") {}
