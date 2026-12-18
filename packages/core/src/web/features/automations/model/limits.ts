// The limits of the automations (Settings › Automations): the pause and the caps, as the
// form reads them and as `SetPreferences` takes them. Pure.

import {
  AUTOMATIONS_AT_ONCE,
  AUTOMATIONS_DEPTH,
  AUTOMATIONS_PER_RULE_DAY,
  AUTOMATIONS_PER_RUN,
  AUTOMATIONS_QUOTA_YIELD_AT,
  type Automations,
  type Preferences,
} from "@daive/sdk/contracts"

/** The caps of the form, in their order, each with its bounds. */
export const LIMITS = [
  { key: "perRuleDay", bounds: AUTOMATIONS_PER_RULE_DAY },
  { key: "atOnce", bounds: AUTOMATIONS_AT_ONCE },
  { key: "perRun", bounds: AUTOMATIONS_PER_RUN },
  { key: "depth", bounds: AUTOMATIONS_DEPTH },
  { key: "quotaYieldAt", bounds: AUTOMATIONS_QUOTA_YIELD_AT },
] as const

export type LimitKey = (typeof LIMITS)[number]["key"]

const BOUNDS: Readonly<Record<LimitKey, { readonly min: number; readonly max: number }>> = {
  perRuleDay: AUTOMATIONS_PER_RULE_DAY,
  atOnce: AUTOMATIONS_AT_ONCE,
  perRun: AUTOMATIONS_PER_RUN,
  depth: AUTOMATIONS_DEPTH,
  quotaYieldAt: AUTOMATIONS_QUOTA_YIELD_AT,
}

/** What the form holds: each cap as typed. */
export type TypedLimits = Readonly<Record<LimitKey, string>>

/** The caps saved, as the form shows them. */
export const typedLimitsOf = (automations: Automations): TypedLimits => ({
  perRuleDay: String(automations.perRuleDay),
  atOnce: String(automations.atOnce),
  perRun: String(automations.perRun),
  depth: String(automations.depth),
  quotaYieldAt: String(automations.quotaYieldAt),
})

/** A whole number typed within `bounds`, or `null`. */
export const wholeOf = (
  typed: string,
  bounds: { readonly min: number; readonly max: number },
): number | null => {
  const trimmed = typed.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return value >= bounds.min && value <= bounds.max ? value : null
}

/** The caps that do not read as a whole number within their bounds. */
export const invalidLimitsOf = (typed: TypedLimits): ReadonlyArray<LimitKey> =>
  LIMITS.filter((limit) => wholeOf(typed[limit.key], limit.bounds) === null).map(
    (limit) => limit.key,
  )

/** Whether a cap typed differs from the one saved. */
export const limitsDirty = (typed: TypedLimits, automations: Automations): boolean =>
  LIMITS.some((limit) => typed[limit.key].trim() !== String(automations[limit.key]))

/** The caps typed as numbers, or `null` while one does not read. */
export const limitsOf = (
  typed: TypedLimits,
): Omit<Automations, "paused" | "pausedUntil"> | null => {
  const read = (key: LimitKey) => wholeOf(typed[key], BOUNDS[key])
  const perRuleDay = read("perRuleDay")
  const atOnce = read("atOnce")
  const perRun = read("perRun")
  const depth = read("depth")
  const quotaYieldAt = read("quotaYieldAt")
  return perRuleDay === null ||
    atOnce === null ||
    perRun === null ||
    depth === null ||
    quotaYieldAt === null
    ? null
    : { perRuleDay, atOnce, perRun, depth, quotaYieldAt }
}

/** The `SetPreferences` patch for a change of the limits: the server replaces `automations` whole. */
export const automationsPatch = (
  preferences: Preferences,
  change: Partial<Automations>,
): { readonly automations: Automations } => ({
  automations: { ...preferences.automations, ...change },
})
