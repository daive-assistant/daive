import { Value } from "@daive/sdk/contracts"
import { Schema } from "effect"

/** An operator of the plan of a query, with those under it. */
export interface PlanNode {
  /** `NodeByLabelScan@neo4j`: its name, and the database it runs on. */
  readonly operatorType: string
  /** `Details`: the expressions it computes, as Neo4j writes them, their texts taken out. */
  readonly arguments?: { readonly Details?: string }
  readonly children?: ReadonlyArray<PlanNode>
}
const PlanNode: Schema.Codec<PlanNode, unknown> = Schema.Struct({
  operatorType: Schema.String,
  arguments: Schema.optionalKey(Schema.Struct({ Details: Schema.optionalKey(Schema.String) })),
  children: Schema.optionalKey(
    Schema.Array(Schema.suspend((): Schema.Codec<PlanNode, unknown> => PlanNode)),
  ),
})

/** What Neo4j's Query API answers, whatever its status: a 202 may hold errors too. */
export const Answer = Schema.Struct({
  data: Schema.optionalKey(
    Schema.Struct({
      fields: Schema.Array(Schema.String),
      values: Schema.Array(Schema.Array(Value)),
    }),
  ),
  errors: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({ code: Schema.String, message: Schema.optionalKey(Schema.String) }),
    ),
  ),
  /** Before 2026.07, Neo4j does not say it. */
  queryType: Schema.optionalKey(Schema.String),
  queryPlan: Schema.optionalKey(PlanNode),
})
export type Answer = typeof Answer.Type
