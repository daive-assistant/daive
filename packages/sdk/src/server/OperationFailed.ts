import { Schema } from "effect"
import { Text, Value } from "../contracts/index.ts"

/**
 * `message` for people (a failed preview on the confirm card, a run's error); `reason` in English,
 * for the model (the tool's error text). `partial`: the outputs of a write that failed part way,
 * so that what already left is known ("No second post"); checked against `outputs` as a success's.
 */
export class OperationFailed extends Schema.TaggedError<OperationFailed>()("OperationFailed", {
  message: Text,
  reason: Schema.String,
  partial: Schema.optionalKey(Schema.Record(Schema.String, Value)),
}) {}
