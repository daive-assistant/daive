import { Effect, type Scope, Stream, SubscriptionRef } from "effect"
import { type CatalogSnapshot, type NamedSchema, namedSchemasOf } from "../contracts/index.ts"

/** The named schemas now, what a plugin follows when it reads what I wrote (`followSpecs`). */
export interface NamedSchemas {
  readonly now: Effect.Effect<ReadonlyArray<NamedSchema>>
  /** At once, then whenever one changes, comes or goes. */
  readonly changes: Stream.Stream<ReadonlyArray<NamedSchema>>
}

const sayAlike = (a: ReadonlyArray<NamedSchema>, b: ReadonlyArray<NamedSchema>): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * The named schemas of the catalog, followed for as long as the scope: a plugin that keeps files
 * holding inputs or outputs reads them again on `changes`, and gives each reference the shape of
 * now. Empty until the catalog has said: a reference then keeps the shape its file holds.
 */
export const followNamedSchemas = (catalog: {
  readonly changes: Stream.Stream<CatalogSnapshot>
}): Effect.Effect<NamedSchemas, never, Scope.Scope> =>
  Effect.gen(function* () {
    const held = yield* SubscriptionRef.make<ReadonlyArray<NamedSchema>>([])
    yield* catalog.changes.pipe(
      Stream.map((snapshot): ReadonlyArray<NamedSchema> => namedSchemasOf(snapshot)),
      Stream.changesWith(sayAlike),
      Stream.runForEach((schemas) => SubscriptionRef.set(held, schemas)),
      Effect.forkScoped,
    )
    return { now: SubscriptionRef.get(held), changes: SubscriptionRef.changes(held) }
  })
