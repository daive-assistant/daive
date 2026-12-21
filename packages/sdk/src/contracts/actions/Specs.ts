import { Schema } from "effect"
import { FieldType } from "../values/FieldType.ts"
import { Text } from "../values/Text.ts"
import { Trust } from "../values/Trust.ts"
import { Value } from "../values/Value.ts"

/** Lower case, digits, `_`; starts with a letter. It is also an environment variable for scripts, so it can never shadow `PATH`. Names starting with `daive_` are reserved. */
export const InputName = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,39}$/))

/** An input of an action, a script or an operation. */
export const InputSpec = Schema.Struct({
  name: InputName,
  type: FieldType,
  label: Text,
  help: Schema.optionalKey(Text),
  /** Default `true`: read it through `isRequired`. */
  required: Schema.optionalKey(Schema.Boolean),
  /** Used when nothing else gives a value. */
  default: Schema.optionalKey(Value),
  /** For text types: a multi-line field in the dialog. */
  multiline: Schema.optionalKey(Schema.Boolean),
  /** For `{ choice }`: labels of its values. */
  choiceLabels: Schema.optionalKey(Schema.Record(Schema.String, Text)),
  /**
   * The field goes under `More` in the launch form: folded, `More` says its value. For an input
   * the person rarely changes (a bound, a mode).
   */
  more: Schema.optionalKey(Schema.Literal(true)),
})
export type InputSpec = typeof InputSpec.Type

/** An output of an action, a script or an operation. */
export const OutputSpec = Schema.Struct({
  name: InputName,
  /** A `{ target }` output names a target it produced: the run lists it in `produced`. */
  type: FieldType,
  label: Text,
  /** In English: what the value is. A model fills it from this (agents' custom outputs). */
  description: Schema.String,
  /** Default `true`: a run whose required output is missing fails. */
  required: Schema.optionalKey(Schema.Boolean),
  /** Default `own`. A script that copies text written by others says `team`. */
  trust: Schema.optionalKey(Trust),
})
export type OutputSpec = typeof OutputSpec.Type

/** `required`, `true` unless it says `false`. */
export const isRequired = (spec: { readonly required?: boolean }): boolean =>
  spec.required !== false
