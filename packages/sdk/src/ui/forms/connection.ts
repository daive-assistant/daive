import type { Tone } from "../types.ts"

/** A fact of a connection test: its tone as the contracts say it. */
export interface CheckFactLike {
  readonly tone: "ok" | "warn" | "danger" | "neutral"
}

/**
 * The tone of a test's result: failed is danger; succeeded with something to check is
 * waiting (partial, "read-only"); succeeded is success.
 */
export const checkTone = (result: {
  readonly ok: boolean
  readonly facts: ReadonlyArray<CheckFactLike>
}): Extract<Tone, "success" | "waiting" | "danger"> => {
  if (!result.ok) return "danger"
  return result.facts.some((fact) => fact.tone === "warn" || fact.tone === "danger")
    ? "waiting"
    : "success"
}
