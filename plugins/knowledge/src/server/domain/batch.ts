import { Value } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Batch } from "../../shared/index.ts"

/** What a write changed, kept on this machine so that it can be undone. */

const Props = Schema.Record(Schema.String, Value)

/** A side of a thing: its type and the properties the write touched, `null` for one it had not. */
const Side = Schema.Struct({ type: Schema.String, props: Props })

/** A thing the write created (`before` null), changed, or removed (`after` null). */
export const ThingChange = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  before: Schema.NullOr(Side),
  after: Schema.NullOr(Side),
})
export type ThingChange = typeof ThingChange.Type

export const RelationChange = Schema.Struct({
  id: Schema.String,
  /** `<title> <NAME> <title>`: what I am told of it. */
  title: Schema.String,
  name: Schema.String,
  from: Schema.String,
  to: Schema.String,
  before: Schema.NullOr(Props),
  after: Schema.NullOr(Props),
})
export type RelationChange = typeof RelationChange.Type

/** The file of a write. */
export const KeptBatch = Schema.Struct({
  version: Schema.Literal(1),
  /** Where it was made: the address, the database and the key of the base. */
  place: Schema.String,
  batch: Batch,
  things: Schema.Array(ThingChange),
  relations: Schema.Array(RelationChange),
})
export type KeptBatch = typeof KeptBatch.Type
