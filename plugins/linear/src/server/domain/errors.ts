import { Schema } from "effect"

/**
 * What Linear's `errors` say, as a reason: Linear answers 200 with `errors`, which an HTTP status
 * does not tell. Read by `extensions.code`, never by the message, which may quote the input. Linear
 * does not tell "does not exist" from "cannot see it".
 */

/** The reasons of `RemoteError` an answer's errors may give. */
export type ErrorReason = "limited" | "refused" | "forbidden" | "missing" | "failed"

/** The `errors` of an answer, as far as the plugin reads them. */
export const GraphQLErrors = Schema.Array(
  Schema.Struct({
    message: Schema.optionalKey(Schema.String),
    extensions: Schema.optionalKey(
      Schema.Struct({ code: Schema.optionalKey(Schema.String) }),
    ),
  }),
)
export type GraphQLErrors = typeof GraphQLErrors.Type

/** Linear's code of the first error that has one, `null` without. */
export const codeOfErrors = (errors: GraphQLErrors): string | null =>
  errors.find((one) => one.extensions?.code !== undefined)?.extensions?.code ?? null

/**
 * The reason of an answer's errors: `RATELIMITED` limited, `AUTHENTICATION_ERROR` refused,
 * `FORBIDDEN` forbidden, `ENTITY_NOT_FOUND` or a message that says "not found" missing; anything
 * else failed. The first error that tells one of these wins.
 */
export const reasonOfErrors = (errors: GraphQLErrors): ErrorReason => {
  for (const error of errors) {
    switch (error.extensions?.code) {
      case "RATELIMITED":
        return "limited"
      case "AUTHENTICATION_ERROR":
        return "refused"
      case "FORBIDDEN":
        return "forbidden"
      case "ENTITY_NOT_FOUND":
        return "missing"
    }
    if (/not found/i.test(error.message ?? "")) return "missing"
  }
  return "failed"
}
