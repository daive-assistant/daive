import type { GraphQLErrors, GraphQLRefusal } from "@daive/sdk/server"

/**
 * What GitHub's GraphQL `errors` say, as a reason: it answers 200 with `errors`, read by their
 * `type` (`NOT_FOUND`) or their `extensions.code` (`undefinedField`), never by their message. Pure.
 */

const reasonOfCode = (code: string): GraphQLRefusal["reason"] | null => {
  switch (code.toUpperCase()) {
    case "RATE_LIMITED":
    case "RATE_LIMIT":
      return "limited"
    case "NOT_FOUND":
      return "missing"
    case "FORBIDDEN":
    case "INSUFFICIENT_SCOPES":
      return "forbidden"
    default:
      return null
  }
}

const codeOf = (error: GraphQLErrors[number]): string | null =>
  error.type ?? error.extensions?.code ?? null

/** The code GitHub gives a field its schema does not have: an older server. */
export const UNKNOWN_FIELD = "undefinedField"

/** The reason of an answer's errors: the first that tells one, else failed, with its code. */
export const refusalOf = (errors: GraphQLErrors): GraphQLRefusal => {
  for (const error of errors) {
    const code = codeOf(error)
    const reason = code === null ? null : reasonOfCode(code)
    if (reason !== null) return { reason, code }
  }
  const code = errors.map(codeOf).find((one) => one !== null) ?? null
  return { reason: "failed", code }
}

/** Whether a part refused is a node GitHub does not let the token read (an organization's SSO). */
export const isRefusedNode = (error: GraphQLErrors[number]): boolean => {
  const code = codeOf(error)
  return (
    code !== null &&
    reasonOfCode(code) === "forbidden" &&
    (error.path ?? []).some((step) => step === "nodes") &&
    typeof error.path?.at(-1) === "number"
  )
}

/** Whether the checks of a commit were refused: a fine-grained token does not read them. */
export const refusesChecks = (errors: GraphQLErrors): boolean =>
  errors.some((error) => (error.path ?? []).includes("statusCheckRollup"))
