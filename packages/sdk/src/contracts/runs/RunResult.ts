import { Schema } from "effect"

/**
 * What Claude declared of its answer: shown as such ("declared by Claude, not checked"). The core
 * never acts on it, except that `blocked` is followed by a `Reply` wait.
 */
export const RunResult = Schema.Struct({
  verdict: Schema.Literals(["ok", "blocked", "failed"]),
  /** At most 1 000 characters. */
  summary: Schema.String,
  /** http(s) only, at most 2 000 characters. */
  url: Schema.NullOr(Schema.String),
})
export type RunResult = typeof RunResult.Type
