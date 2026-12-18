/**
 * `rules.json` and `firings.json` of version 1 as version 2 keeps them: a rule no longer says its
 * mode, my yes to its starting alone does (`Rule.allowed`); a firing says `alone` or `ask`.
 * `firings.json` of version 2 as version 3 keeps it: no firing waits for my go-ahead any more (its
 * run waits in the queue), so those that did are set aside, for the engine to launch.
 */
import { CORE_RULES_OWNER } from "@daive/sdk/contracts"

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw)

/**
 * One rule of version 1: `mode: "auto"` on a rule of mine (owner `core`) was my yes, given before
 * Daive kept what I saw (`saw: null`, adopted at its first start); anything else asks first, a
 * plugin's rule included (it was held to `queue` whatever it said). `mode` goes.
 */
export const ruleV1toV2 = (rule: unknown): unknown => {
  if (!isRecord(rule)) return rule
  const { mode, ...rest } = rule
  const at = typeof rule.updatedAt === "number" ? rule.updatedAt : 0
  if (mode === "auto" && rule.owner === CORE_RULES_OWNER) {
    return { ...rest, allowed: { at, saw: null } }
  }
  return { ...rest, allowed: null }
}

/** `rules.json`, 1 → 2. */
export const rulesFileV1toV2 = (raw: unknown): unknown => {
  if (!isRecord(raw)) return raw
  const rules = Array.isArray(raw.rules) ? raw.rules.map(ruleV1toV2) : raw.rules
  return { ...raw, version: 2, rules }
}

/** The mode a firing of version 1 says, in the words of version 2. */
const MODES: Readonly<Record<string, string>> = { auto: "alone", queue: "ask" }

/** One firing of version 1: `auto` becomes `alone`, `queue` becomes `ask`. */
export const firingV1toV2 = (firing: unknown): unknown => {
  if (!isRecord(firing)) return firing
  const mode = typeof firing.mode === "string" ? MODES[firing.mode] : undefined
  if (mode === undefined) return firing
  return { ...firing, mode }
}

/** `firings.json`, 1 → 2. */
export const firingsFileV1toV2 = (raw: unknown): unknown => {
  if (!isRecord(raw)) return raw
  const firings = Array.isArray(raw.firings) ? raw.firings.map(firingV1toV2) : raw.firings
  return { ...raw, version: 2, firings }
}

/**
 * `firings.json`, 2 → 3: each firing that waited for my go-ahead (`queued`) is set aside
 * (`setAside`), as one still to launch (`launching`); the engine makes each a run that waits for my
 * go-ahead once the plugins are there, or skips it.
 */
export const firingsFileV2toV3 = (raw: unknown): unknown => {
  if (!isRecord(raw)) return raw
  const all = Array.isArray(raw.firings) ? raw.firings : []
  const waits = (firing: unknown) => isRecord(firing) && firing.status === "queued"
  return {
    ...raw,
    version: 3,
    firings: all.filter((firing) => !waits(firing)),
    setAside: all.filter(waits).map((firing) => ({
      ...(firing as Record<string, unknown>),
      status: "launching",
      run: null,
    })),
  }
}
