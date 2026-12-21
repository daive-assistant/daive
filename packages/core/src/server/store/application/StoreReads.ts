import { StoreMessages, type Text } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { RUN_ROWS_LIMIT, type RunRowQuery, type RunStores, StoreRefused } from "@daive/sdk/server"
import { Context, Effect, Layer } from "effect"
import { PluginGate } from "../../platform/index.ts"
import type { FieldDeclaration, KindSchema, StoreSchema } from "../domain/schema.ts"
import type { RowQuery } from "../domain/sql.ts"
import { DataSources } from "./DataSources.ts"
import { Stores } from "./Stores.ts"

/** Whether `value`, as a query gave it, is one the field type compares with; if not, the sentence. */
const whereProblem = (
  kind: string,
  field: string,
  type: FieldDeclaration,
  value: unknown,
): Text | null => {
  const named = { kind, field }
  if (typeof type === "object") {
    return typeof value === "string" || typeof value === "number"
      ? null
      : StoreMessages.text("whereType.ref", named)
  }
  switch (type) {
    case "number":
      return typeof value === "number" ? null : StoreMessages.text("whereType.number", named)
    case "boolean":
      return typeof value === "boolean" ? null : StoreMessages.text("whereType.boolean", named)
    case "string":
    case "string[]":
      return typeof value === "string" ? null : StoreMessages.text("whereType.string", named)
  }
}

/** A whole name as its plugin and its local name: no plugin's id holds a `.`. */
const splitName = (whole: string): readonly [owner: string, name: string] => {
  const at = whole.indexOf(".")
  return at === -1 ? ["", whole] : [whole.slice(0, at), whole.slice(at + 1)]
}

/**
 * The stores of every plugin read by whole names, for the body of a run (the SDK's `RunStores`,
 * through the port the runs have). `Stores` takes a name nobody declared for a bug of the plugin
 * that reads its own store; here it comes from code I wrote, so each is checked first and refused
 * with a sentence. The runs mark what reads it: this only reads. A read waits while a plugin is
 * swapped (`PluginGate.settled`, 5 s at most): its store is withdrawn meanwhile, and would be
 * refused as unknown.
 */
export class StoreReads extends Context.Service<StoreReads, RunStores>()(
  "@daive/core/server/store/StoreReads",
) {
  static readonly layer = Layer.effect(
    StoreReads,
    Effect.gen(function* () {
      const stores = yield* Stores
      const sources = yield* DataSources
      const gate = yield* PluginGate
      const sentences = new CatalogRegistry()
      sentences.register(StoreMessages)
      const refused = (message: Text) =>
        new StoreRefused({ message, reason: sentences.render(message, "en") })

      const kindNamed = (whole: string) =>
        Effect.gen(function* () {
          yield* gate.settled
          const [owner, name] = splitName(whole)
          const schema = yield* stores.schema(owner)
          const kind = schema?.kinds.get(name)
          if (schema === undefined || kind === undefined) {
            return yield* refused(StoreMessages.text("unknownKind", { kind: whole }))
          }
          return { owner, schema, kind }
        })

      /** The local name of the data source `whole`, when it reads rows of `kind`. */
      const sourceOfKind = (whole: string, owner: string, schema: StoreSchema, kind: KindSchema) =>
        Effect.gen(function* () {
          const [sourceOwner, name] = splitName(whole)
          const source = sourceOwner === owner ? schema.sources.get(name) : undefined
          if (source === undefined) {
            const declared = (yield* stores.schema(sourceOwner))?.sources.has(name) === true
            return yield* refused(
              declared
                ? StoreMessages.text("notItsSource", {
                    kind: `${owner}.${kind.name}`,
                    source: whole,
                  })
                : StoreMessages.text("unknownSourceNamed", { source: whole }),
            )
          }
          // A row another kind owns comes with its owner.
          if (!source.kinds.includes(kind.owner?.kind ?? kind.name)) {
            return yield* refused(
              StoreMessages.text("notItsSource", {
                kind: `${owner}.${kind.name}`,
                source: whole,
              }),
            )
          }
          return name
        })

      /** The query of the store that `query` is, its names checked and made local. */
      const queryOf = (query: RunRowQuery) =>
        Effect.gen(function* () {
          const { owner, schema, kind } = yield* kindNamed(query.kind)
          const where = query.where ?? {}
          for (const [field, value] of Object.entries(where)) {
            const type = Object.hasOwn(kind.fields, field) ? kind.fields[field] : undefined
            if (type === undefined) {
              return yield* refused(StoreMessages.text("unknownField", { kind: query.kind, field }))
            }
            const problem = whereProblem(query.kind, field, type, value)
            if (problem !== null) return yield* refused(problem)
          }
          const source =
            query.source === undefined
              ? undefined
              : yield* sourceOfKind(query.source, owner, schema, kind)
          const local: RowQuery = {
            kind: kind.name,
            where,
            ...(source === undefined ? {} : { source: { name: source } }),
          }
          return { owner, local }
        })

      return StoreReads.of({
        get: Effect.fn("store.StoreReads.get")(function* (kind, id) {
          const named = yield* kindNamed(kind)
          return yield* stores.get(named.owner, named.kind.name, id)
        }),
        rows: Effect.fn("store.StoreReads.rows")(function* (query) {
          const limit = query.limit ?? RUN_ROWS_LIMIT.default
          if (!Number.isInteger(limit) || limit < 1 || limit > RUN_ROWS_LIMIT.max) {
            return yield* refused(StoreMessages.text("rowsLimit", { max: RUN_ROWS_LIMIT.max }))
          }
          const { owner, local } = yield* queryOf(query)
          return yield* stores.rows(owner, { ...local, limit })
        }),
        count: Effect.fn("store.StoreReads.count")(function* (query) {
          const { owner, local } = yield* queryOf(query)
          return yield* stores.count(owner, local)
        }),
        refresh: Effect.fn("store.StoreReads.refresh")(function* (source) {
          yield* gate.settled
          const [owner, name] = splitName(source)
          if ((yield* stores.schema(owner))?.sources.has(name) !== true) {
            return yield* refused(StoreMessages.text("unknownSourceNamed", { source }))
          }
          yield* sources.refreshOf(owner, name)
        }),
        refreshRow: Effect.fn("store.StoreReads.refreshRow")(function* (kind, id) {
          const named = yield* kindNamed(kind)
          return yield* sources.refreshRowOf(named.owner, named.kind.name, id)
        }),
      })
    }),
  )
}
